import { createClient } from '@supabase/supabase-js';

// Only PUBLIC values are read here. A service_role / secret key must never be
// placed in a VITE_ variable — it would be visible to everyone on the internet.
const url = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const key = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
const looksLikePlaceholder = (value) => /YOUR_|PLACEHOLDER|REPLACE|example/i.test(value);

const payloadRole = (() => {
  try {
    const part = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part)).role || '';
  } catch { return ''; }
})();

let configured = Boolean(url && key && /^https?:\/\//i.test(url)
  && !looksLikePlaceholder(url) && !looksLikePlaceholder(key));

if (!url || !key) {
  console.error('[Supabase] Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY. Add them to client/.env.local. The app will keep using the old Express server for now.');
  configured = false;
} else if (looksLikePlaceholder(url) || looksLikePlaceholder(key)) {
  console.error('[Supabase] Your .env.local still has placeholder values. Paste the real URL and publishable key from Supabase Dashboard → Project Settings → API.');
  configured = false;
} else if (payloadRole === 'service_role') {
  console.error('[Supabase] You pasted a service_role key into the frontend. That key is a secret! Delete it, refresh your key in Supabase, and use the publishable (anon) key instead.');
  configured = false;
}

export const supabaseConfigured = configured;
export const supabase = configured
  ? createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;
