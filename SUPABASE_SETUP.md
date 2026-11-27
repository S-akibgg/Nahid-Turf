# Supabase setup for Nahid Turf (beginner guide)

This app can use Supabase for **login/signup** and **bookings**. Until you paste
real keys into `client/.env.local`, it keeps using the old Express server, so
nothing breaks while you set up.

---

## 1. Find your keys (Supabase Dashboard)

1. Sign in at https://supabase.com and open your project.
2. Bottom-left: **Project Settings → API**.
3. Copy:
   - **Project URL** → goes into `client/.env.local` as `VITE_SUPABASE_URL`
   - **Publishable key** (called `anon` key in older projects) → `VITE_SUPABASE_PUBLISHABLE_KEY`
4. The Express server also checks Supabase sessions. If `SUPABASE_JWT_SECRET`
   is already configured in `server/.env`, keep it there. Never put it in a
   `VITE_` variable or share it. New Supabase projects may use signing keys
   that cannot be verified with the legacy JWT secret; in that case the server
   bridge must be changed to verify tokens through Supabase Auth's JWKS endpoint.
5. Never put the `service_role` key in `client/.env.local`. It can read and write
   everything and would be visible to every visitor.

Restart both dev servers after editing `.env` files.

---

## 2. URL Configuration (Dashboard → Authentication → URL Configuration)

- **Site URL:** `http://localhost:5173`
- **Redirect URLs:** add both
  - `http://localhost:5173/reset-password`
  - `http://localhost:5173/**` (handy while testing other pages)
- Click **Save**.

When you deploy, add your real domain here too and change Site URL to it.

### Email confirmation (for local testing)

Dashboard → **Authentication → Providers → Email**:

- For quick testing, turn **Confirm email OFF**. Signup logs you in immediately.
- For a realistic test, leave it ON. After signup, open the confirmation email
  (or in a local dev project check **Authentication → Users**) and click the link.
- Turnstile/bot protection can later be enabled under **Authentication → Captcha**.

---

## 3. Paste this SQL into Supabase SQL Editor

Dashboard → **SQL Editor → New query**, paste all of it, then **Run**.
It is safe to run more than once.

```sql
-- 1. One public profile per auth user. Role decides who is an admin.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  phone text not null default '',
  role text not null default 'client' check (role in ('client','owner','manager')),
  created_at timestamptz not null default now()
);

-- 2. Auto-create a profile when someone signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, phone, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'name', ''), split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'phone', ''),
    -- User metadata can be chosen by the person signing up, so roles always
    -- start as client. An administrator assigns roles separately.
    'client'
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- 3. Is the current user an admin? Used by the security policies below.
-- A user cannot make themselves an admin by editing their own profile.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('owner','manager')
  );
$$;

-- 4. Turf list (the website still reads turf details from the Express server;
--    this table exists for bookings and future Supabase use).
create table if not exists public.turfs (
  id bigint primary key,
  owner_id uuid,
  name text not null,
  location text not null default '',
  price_per_hour numeric not null default 1200,
  slot_minutes integer not null default 60,
  open_hour integer not null default 6,
  close_hour integer not null default 24,
  phone text not null default '',
  amenities text not null default '',
  image text,
  price_afternoon numeric,
  price_night numeric,
  price_midnight numeric,
  bkash_number text not null default '',
  nagad_number text not null default ''
);

insert into public.turfs (id, name, location, price_per_hour)
values (1, 'Nahid Turf', 'Your location', 1200)
on conflict (id) do nothing;

create table if not exists public.turf_months (
  turf_id bigint not null references public.turfs(id) on delete cascade,
  month text not null,
  mode text not null check (mode in ('open','preview','closed')),
  primary key (turf_id, month)
);

-- 5. Bookings. One row per selected slot.
create table if not exists public.bookings (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  turf_id bigint not null,
  date date not null,
  start_min integer not null,
  start_hour integer not null default 0,
  format text not null check (format in ('5v5','7v7')),
  price numeric not null default 0,
  discount numeric not null default 0,
  coupon_code text,
  payment_method text not null check (payment_method in ('bkash','nagad')),
  trx_id text not null default '',
  payment_status text not null default 'submitted',
  status text not null default 'pending'
    check (status in ('pending','confirmed','cancelled','blocked')),
  created_at timestamptz not null default now()
);

-- This is what stops two people from taking the same slot.
create unique index if not exists bookings_no_double
  on public.bookings (turf_id, date, start_min)
  where status in ('pending','confirmed','blocked');

create index if not exists bookings_user_date
  on public.bookings (user_id, date desc, start_min desc);

-- 6. Returns only taken slot numbers. Other users' booking rows stay private.
create or replace function public.get_taken_slots(p_turf_id bigint, p_date date)
returns table (start_min integer)
language sql stable security definer set search_path = public as $$
  select b.start_min from public.bookings b
  where b.turf_id = p_turf_id and b.date = p_date
    and b.status in ('pending','confirmed','blocked');
$$;

grant execute on function public.get_taken_slots(bigint, date) to anon, authenticated;

-- 7. Row Level Security — EVERY table gets it. No table is left open.
alter table public.profiles    enable row level security;
alter table public.turfs       enable row level security;
alter table public.turf_months enable row level security;
alter table public.bookings    enable row level security;

-- Remove any older policies on these tables first. PostgreSQL combines
-- permissive policies with OR, so an old broad policy must not survive.
do $$
declare old_policy record;
begin
  for old_policy in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('profiles', 'turfs', 'turf_months', 'bookings')
  loop
    execute format('drop policy %I on %I.%I', old_policy.policyname,
      old_policy.schemaname, old_policy.tablename);
  end loop;
end $$;

drop policy if exists "profiles own read" on public.profiles;
create policy "profiles own read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles own update" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists "profiles admin all" on public.profiles;
create policy "profiles admin all" on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Users may edit their name and phone, but not their role or identity.
revoke update on public.profiles from authenticated;
grant update (name, phone) on public.profiles to authenticated;

drop policy if exists "turfs public read" on public.turfs;
create policy "turfs public read" on public.turfs for select to anon, authenticated
  using (true);
drop policy if exists "turfs admin all" on public.turfs;
create policy "turfs admin all" on public.turfs for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "months public read" on public.turf_months;
create policy "months public read" on public.turf_months for select to anon, authenticated
  using (true);
drop policy if exists "months admin all" on public.turf_months;
create policy "months admin all" on public.turf_months for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "bookings own read" on public.bookings;
create policy "bookings own read" on public.bookings for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "bookings own insert" on public.bookings;
create policy "bookings own insert" on public.bookings for insert to authenticated
  with check (
    public.is_admin() or (
      user_id = auth.uid()
      and status = 'pending'
      and payment_status = 'submitted'
    )
  );
drop policy if exists "bookings own update" on public.bookings;
create policy "bookings own update" on public.bookings for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (
    public.is_admin() or (user_id = auth.uid() and status = 'cancelled')
  );
drop policy if exists "bookings own delete" on public.bookings;
create policy "bookings own delete" on public.bookings for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- 8. Permissions. Reset them so old broad grants do not remain.
revoke all on public.profiles, public.turfs, public.turf_months, public.bookings
  from public, anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select on public.turfs, public.turf_months to anon, authenticated;
grant select, insert, update, delete on public.bookings to authenticated;
grant select, update (name, phone) on public.profiles to authenticated;
grant insert, update, delete on public.turfs, public.turf_months to authenticated;

-- Admins can view every profile, but role assignment stays in the SQL Editor
-- or a trusted server Admin API. Users cannot update a role column.

-- A database trigger prevents a user from editing protected booking fields
-- while cancelling, even if they send extra columns in the same request.
create or replace function public.guard_booking_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    if old.user_id <> auth.uid()
       or old.status <> 'pending'
       or new.status <> 'cancelled'
       or (to_jsonb(new) - 'status') <> (to_jsonb(old) - 'status') then
      raise exception 'You may only cancel your own pending booking';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists guard_booking_update_trigger on public.bookings;
create trigger guard_booking_update_trigger
  before update on public.bookings
  for each row execute function public.guard_booking_update();
```

### Make an admin

Before assigning anyone admin access, review existing `profiles.role` values
in Supabase and existing `users.role` / `users.is_manager` records in the
Express SQLite database. If an earlier version of the app or SQL let users set
their own role, change any unexpected `owner` or `manager` role back to
`client` before opening the site publicly.

Sign up normally. Assign admin roles only from a trusted admin path. For the
Express dashboards, update the user's `app_metadata.role` to `manager` or
`owner` in **Authentication → Users → Edit user → App Metadata** (or use a
server-side Admin API). Do not set `user_metadata.role`: users can edit their
own user metadata. For the SQL policies, change `profiles.role` using the SQL
Editor; normal users cannot update that column.

---

## 4. Beginner test guide

1. Start both servers: `cd server && npm run dev` and `cd client && npm run dev`.
2. Open http://localhost:5173. You should see the normal site (no design change).
3. **Signup:** Log in → New here? Register → fill name, email, phone, password →
   Create account. If email confirmation is ON, confirm first.
4. **Login:** Log out, then log in with the same email/password.
5. **Forgot password:** Log in form → Forgot password? → enter email → you
   should see the generic message and receive a Supabase email with a link to
   `/reset-password`. Open it and set a new password. Log in with the new one.
6. **Logout:** header → Log out.
7. **Booking:** choose a format, date, slot, pay method, paste a TrxID, submit.
   The slot should show as booked. Open **My bookings** — your booking appears.
8. **Double booking:** try to book the same slot again — the slot is marked
   booked; the unique index also rejects two active rows for that slot.
9. **Privacy:** sign up a second user. In My bookings, user 2 must never see
   user 1's bookings. Check **Table Editor → bookings** in Supabase if unsure.

### How the current split works

Supabase Auth owns web login, and Supabase RLS limits booking reads to the
signed-in user. The booking screen still asks the Express server to validate
the slot, coupon, payment reference, and price; Express remains authoritative
for those checks and for manager payment approval. Manual bookings are written
to both databases, so keep the server running during local testing.

### Known limits (intentionally left on the Express server)

- bKash secure checkout, Cloudflare Turnstile secret, AI calls, and staff
  dashboards still use the Express server through the token bridge.
- A secure-bKash checkout writes its booking into Express only. Manual TrxID
  bookings (the default local setup) are written to both stores.
- If you later move everything to Supabase, add a database webhook/Edge Function
  to mirror secure-checkout bookings too.
