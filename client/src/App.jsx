import { useState, useEffect, useRef, useCallback } from 'react';
import { api, apiBase, isNative, uploadReviewPhoto } from './api.js';
import { getToken, setToken, clearToken, takeLegacyToken } from './secureToken.js';
import { supabase, supabaseConfigured } from './lib/supabaseClient.js';
import BotCheck from './BotCheck.jsx';
import Footer from './Footer.jsx';
import SiteHeader from './SiteHeader.jsx';
import GalleryPage from './Gallery.jsx';
import HeroCardShuffle from './components/HeroCardShuffle';
import { GALLERY_ITEMS } from './heroSlides.js';
import { TURF } from './siteInfo.js';
// Match the server's turf day in Bangladesh: before 6 AM, it is still yesterday's turf date.
const today = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const d = new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);
  if (Number(parts.hour) < 6) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const isoWeek = (dateValue = today()) => {
  const date = new Date(`${dateValue}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 3 - ((date.getUTCDay() + 6) % 7));
  const year = date.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(4 - ((jan4.getUTCDay() + 6) % 7));
  const week = 1 + Math.round((date - monday) / 604800000);
  return `${year}-W${String(week).padStart(2, '0')}`;
};
const dhakaDate = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const nowMin = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const hour = Number(parts.hour);
  return hour * 60 + Number(parts.minute) + (hour < 6 ? 1440 : 0);
};
const hr = (h) => `${String(h).padStart(2, '0')}:00`;
const PLACEHOLDER = '/turf-placeholder.svg';
const MAIN_TURF = 'Nahid Turf';
// The intro/login background now uses the b-roll clip (previously login.mp4).
const LOGIN_VIDEO = '/media/broll.mp4';
const LOGIN_POSTER = '/media/login-poster.jpg';
const LOGIN_BGM = '/media/login-bgm.m4a';
const BGM_KEY = 'turf_bgm';
const BGM_VOLUME = 0.35;
const OWNERS = [
  {
    name: 'Nahid Islam',
    role: 'Founder & Managing Partner',
    photo: '/media/owners/nahid.jpg',
    bio: 'The vision behind Nahid Turf. Sakib turned an empty patch of ground into the neighbourhood\'s favourite night-time pitch.',
  },
  {
    name: 'Mujakker Ali Sakib',
    role: 'Co-founder & Ground Director',
    photo: '/media/owners/sakib.jpg',
    bio: 'Keeper of the grass. Nahid plans every renovation and makes sure the surface plays true, season after season.',
  },
  {
    name: 'Mushfiqur Rubayet',
    role: 'Head of Operations',
    photo: '/media/owners/rubayet.jpg',
    bio: 'Runs the nightly rhythm — lights, nets, safety checks and a spotless changing room before the first whistle.',
  },
  {
    name: 'Rifat Chowdhury',
    role: 'Bookings & Finance',
    photo: '/media/owners/owner-4.jpg',
    bio: 'The friendly voice on the phone. Rifat keeps slots fair, payments clear and every booking accounted for.',
  },
  {
    name: 'Arif Hossain',
    role: 'Marketing & Community',
    photo: '/media/owners/owner-5.jpg',
    bio: 'Builds the leagues, tournaments and late-night rivalries that keep the turf buzzing all week long.',
  },
];
const FAQS = [
  {
    q: 'How do I book a slot at Nahid Turf?',
    a: 'Pick a month and date, tap the available time slots you want, then continue to payment. Pay with bKash or Nagad. Secure bKash checkout confirms automatically; otherwise send the money and paste the TrxID for the manager to verify.',
  },
  {
    q: 'When is my booking confirmed?',
    a: 'A secure bKash checkout booking is confirmed after the server verifies the payment. Manual bKash and Nagad bookings stay pending until the manager checks the TrxID. Check the status in My bookings.',
  },
  {
    q: 'Can I cancel a booking?',
    a: 'Yes — pending bookings can be cancelled from My bookings up to 3 hours before kick-off. Confirmed bookings cannot be cancelled online, so please contact the turf directly if something changes.',
  },
  {
    q: 'What is Day vs Floodlight pricing?',
    a: 'Day slots (6 AM–4:59 PM) are ৳1,200 for 5-a-side and ৳1,400 for 7-a-side. Floodlight slots (5 PM–5:59 AM, including post-midnight slots) are ৳1,500 and ৳1,700. Each slot card shows its exact price.',
  },
  {
    q: 'How do late-night slots work?',
    a: 'The turf day runs from 6 AM to 6 AM. A 1 AM slot belongs to the previous day, so pick the earlier date — it is marked "Late night, same date". The date only rolls over at 6 AM.',
  },
  {
    q: 'Can I book several slots or use a coupon?',
    a: 'Add up to 2 slots to one booking — even across different dates — and pay for them together in a single payment. If you have a coupon code, apply it at checkout to see the discount before paying.',
  },
];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^01[3-9]\d{8}$/;
const digits = (v) => String(v).replace(/\D/g, '').slice(0, 11);
const PW_RULES = [
  ['At least 8 characters', (v) => v.length >= 8],
  ['Lowercase letter', (v) => /[a-z]/.test(v)],
  ['Uppercase letter', (v) => /[A-Z]/.test(v)],
  ['A number', (v) => /\d/.test(v)],
  ['A symbol', (v) => /[^A-Za-z0-9]/.test(v)],
];
const nameProblem = (name) => {
  if (name.length < 2) return 'Enter your full name (at least 2 characters).';
  if (name.length > 60) return 'Name must be 60 characters or fewer.';
  if (!/^[\p{L}\p{M}][\p{L}\p{M}.'’ -]*$/u.test(name))
    return 'Name can only contain letters, spaces, dots, apostrophes and hyphens.';
  return '';
};
const fallback = (e) => { e.currentTarget.onerror = null; e.currentTarget.src = PLACEHOLDER; };
// Dynamic pricing mirrors server/src/index.js. Rates come from /api/config when available.
const DEFAULT_RATES = { '5v5': { day: 1200, peak: 1500 }, '7v7': { day: 1400, peak: 1700 } };
const PERIOD_LABEL = { day: 'Day', peak: 'Floodlight' };
const isPeakMinute = (m) => {
  const minute = ((Number(m) % 1440) + 1440) % 1440;
  return minute >= 17 * 60 || minute < 6 * 60;
};
const slotPeriod = (m) => (isPeakMinute(m) ? 'peak' : 'day');
const rateFor = (rates, format, m) => (rates?.[format] || DEFAULT_RATES[format] || {})[slotPeriod(m)] || 0;
const tm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const span = (m, d = 60) => `${tm(m)} – ${tm(m + d)}`;
const slotsOf = (t) => { const out = []; const d = t.slot_minutes || 60; for (let m = t.open_hour * 60; m + d <= t.close_hour * 60; m += d) out.push(m); return out; };
const monthKeys = (n) => Array.from({ length: n }, (_, i) => { const d = new Date(today() + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + i, 1); return d.toISOString().slice(0, 7); });
const monthName = (k) => new Date(k + '-01T00:00:00Z').toLocaleString('en', { month: 'long', timeZone: 'UTC' });
const daysOf = (ym) => { const out = []; const d = new Date(ym + '-01T00:00:00Z'); while (d.toISOString().slice(0, 7) === ym) { const x = d.toISOString().slice(0, 10); if (x >= today()) out.push(x); d.setUTCDate(d.getUTCDate() + 1); } return out; };
const MODE_LABEL = { open: 'Online booking', preview: 'Trial preview', closed: 'Closed' };
const chips = (t) => (t.amenities || '').split(',').map((x) => x.trim()).filter(Boolean);
const payText = (r) => (r.payment_method ? `${r.payment_method.toUpperCase()} ${r.trx_id || (r.payment_status === 'processing' ? 'checkout in progress' : '')}${r.coupon_code ? ` · ${r.coupon_code} −৳${r.discount}` : ''}` : '—');

const INTRO_KEY = 'turf_intro_seen';
const TURNSTILE_ENABLED = Boolean(import.meta.env.VITE_TURNSTILE_SITE_KEY);

// Header links that open their own page instead of scrolling the home page.
// FAQ is intentionally left out: it stays on the home page.
const PAGE_BY_SECTION = {
  home: 'turfs',
  amenities: 'amenities',
  gallery: 'gallery',
  contact: 'contact',
  owners: 'about',
};

// Standalone account-recovery pages use real URLs. Every other URL keeps the
// existing single-page view behaviour, so no existing route or booking flow changes.
const AUTH_PAGE_ROUTES = ['/forgot-password', '/reset-password'];
const authRouteFromLocation = () => {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  return AUTH_PAGE_ROUTES.includes(path) ? path : '';
};
const navigateTo = (path) => {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new Event('turf:navigate'));
};
const RESET_MESSAGE = "If that email exists, we've sent a reset link.";
// The theme header applies this on the main site; standalone pages need it too.
const applySavedFontColor = () => {
  try {
    const saved = localStorage.getItem('turf_font_color');
    if (['var(--color-teal-deep)', 'var(--color-teal-medium)', 'var(--color-earth-brown)', 'var(--color-taupe)'].includes(saved)) {
      document.documentElement.style.setProperty('--font-primary', saved);
      document.documentElement.style.setProperty('--ink', 'var(--font-primary)');
    }
  } catch { /* private mode */ }
};

export default function App() {
  const [user, setUser] = useState(null);
  const [view, setView] = useState('turfs');
  const [bkashNotice, setBkashNotice] = useState('');
  const [activeSection, setActiveSection] = useState('home');
  const [intro, setIntro] = useState(() => {
    try { return sessionStorage.getItem(INTRO_KEY) !== '1'; } catch { return true; }
  });
  const [authOpen, setAuthOpen] = useState(false);
  const [authReason, setAuthReason] = useState('');
  const pending = useRef(null);
  const authChanged = useRef(false);
  const [route, setRoute] = useState(authRouteFromLocation);
  const goLogin = useCallback(() => {
    authChanged.current = true;
    clearToken();
    setUser(null);
    navigateTo('/');
    window.dispatchEvent(new Event('turf:open-login'));
  }, []);

  // Supabase owns the login session. We exchange its access token for the old
  // Express cookie so payments, Turnstile, AI and staff dashboards still work.
  const applySession = async (session) => {
    if (!session) {
      api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
      setUser(null);
      return;
    }
    authChanged.current = true;
    try {
      const data = await api('/auth/supabase', { method: 'POST', body: { access_token: session.access_token } });
      setUser({ ...data.user, email: session.user.email, supabaseUid: session.user.id });
    } catch (error) {
      console.error('[Supabase] Could not create the local session:', error.message);
      setUser(null);
    }
  };

  useEffect(() => {
    const sync = () => setRoute(authRouteFromLocation());
    const openLoginFromPage = () => { setRoute(''); setAuthOpen(true); setAuthReason(''); };
    window.addEventListener('popstate', sync);
    window.addEventListener('turf:navigate', sync);
    window.addEventListener('turf:open-login', openLoginFromPage);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('turf:navigate', sync);
      window.removeEventListener('turf:open-login', openLoginFromPage);
    };
  }, []);

  useEffect(() => {
    // Older builds kept bearer tokens in localStorage. Remove them everywhere
    // and move any still-valid WebView token into the secure store.
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    let active = true;
    const legacy = takeLegacyToken();
    if (supabaseConfigured) {
      supabase.auth.getSession().then(({ data }) => {
        if (active && !authChanged.current) applySession(data.session);
      });
      const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        if (event === 'SIGNED_OUT') {
          authChanged.current = false;
          api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
          setUser(null);
          return;
        }
        if (!authChanged.current) applySession(session);
      });
      return () => { active = false; subscription.unsubscribe(); };
    }
    const start = async () => {
      if (legacy) await setToken(legacy);
      try {
        const { user: account } = await api('/auth/me');
        if (active && !authChanged.current) setUser(account);
      } catch {
        if (active && !authChanged.current) setUser(null);
      }
    };
    start();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get('bkash');
    const messages = {
      success: 'bKash payment verified. Your booking is confirmed.',
      failed: 'bKash payment was not completed. Your booking was not confirmed.',
      expired: 'The bKash checkout expired. Please select the slots and try again.',
      pending: 'bKash is still verifying your payment. Refresh My bookings in a moment.',
    };
    if (!messages[status]) return;
    setBkashNotice(messages[status]);
    setView('mine');
    const url = new URL(window.location.href);
    url.searchParams.delete('bkash');
    window.history.replaceState({}, '', url);
  }, []);

  const finishIntro = () => {
    try { sessionStorage.setItem(INTRO_KEY, '1'); } catch { /* private mode */ }
    setIntro(false);
  };

  useEffect(() => {
    if (!authOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [authOpen]);

  const login = async (data) => {
    authChanged.current = true;
    if (isNative() && data.token) await setToken(data.token);
    else await clearToken();
    localStorage.removeItem('user');
    setUser(data.user);
    // Stay on the page the visitor was viewing (home, about, amenities, gallery, contact…).
    setAuthOpen(false);
    setAuthReason('');
    // Run whatever the visitor was trying to do (open payment, apply a coupon…)
    const next = data.user.role === 'client' ? pending.current : null;
    pending.current = null;
    if (next) window.setTimeout(next, 0);
  };

  // Used by the booking UI: keep the page mounted, open login on top, then continue.
  const requireLogin = (after, reason = 'Log in to continue.') => {
    pending.current = after || null;
    setAuthReason(reason);
    setAuthOpen(true);
  };

  const openLogin = () => {
    pending.current = null;
    setAuthReason('');
    setAuthOpen(true);
  };

  const closeAuth = () => {
    pending.current = null;
    setAuthOpen(false);
    setAuthReason('');
  };

  const logout = () => {
    authChanged.current = true;
    if (supabaseConfigured) supabase.auth.signOut().catch(() => {});
    api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    clearToken();
    localStorage.removeItem('user');
    setUser(null);
    setView('turfs');
    setActiveSection('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // The public site is one long page, so the header links scroll to a section.
  // Turfs load asynchronously — wait briefly for the section to exist before scrolling.
  const waitForSection = (id, tries = 0) => {
    const el = document.getElementById(id);
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (tries < 30) window.setTimeout(() => waitForSection(id, tries + 1), 100);
  };
  const goSection = (id) => {
    if (user?.role === 'manager' || user?.role === 'owner') return;
    setActiveSection(id);
    // FAQ stays on the home page, so switch back home first and then scroll to it.
    if (id === 'faq') {
      const switching = view !== 'turfs';
      if (switching) setView('turfs');
      if (switching) window.setTimeout(() => waitForSection('faq'), 60);
      else waitForSection('faq');
      return;
    }
    setView(PAGE_BY_SECTION[id] || 'turfs');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const goBook = () => {
    if (user?.role === 'manager' || user?.role === 'owner') return;
    setActiveSection('');
    setView('book');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const goMine = () => { setActiveSection(''); setView('mine'); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  if (route === '/forgot-password') return <ForgotPassword onHomeLogin={goLogin} onSwitch={navigateTo} />;
  if (route === '/reset-password') return <ResetPassword onHomeLogin={goLogin} onSwitch={navigateTo} />;
  if (intro) return <Intro onDone={finishIntro} />;

  const isClient = !user || user.role === 'client';
  return (
    <>
      <SiteHeader
        user={user}
        view={view}
        active={activeSection}
        onLogin={openLogin}
        onLogout={logout}
        onBook={goBook}
        onMine={goMine}
        onNavigate={goSection}
      />
      <main>
        {bkashNotice && <div className={'banner ' + (bkashNotice.startsWith('bKash payment verified') ? '' : 'warn')} role="status">
          {bkashNotice} <button type="button" onClick={() => setBkashNotice('')} aria-label="Dismiss payment message">×</button>
        </div>}
        {user?.role === 'manager' ? (
          <><Manager /><ReviewAdmin /><CouponAdmin /><ComplaintAdmin /><UserLookup /></>
        ) : user?.role === 'owner' ? (
          <Owner user={user} />
        ) : user && view === 'mine' ? (
          <MyBookings user={user} />
        ) : view === 'gallery' ? (
          <GalleryPage />
        ) : view === 'contact' ? (
          <ContactPage user={user} onRequireLogin={requireLogin} />
        ) : view === 'about' ? (
          <AboutPage />
        ) : (
          <Turfs
            user={user}
            onRequireLogin={requireLogin}
            page={view === 'amenities' ? 'amenities' : view === 'book' ? 'book' : 'home'}
            onBack={() => goSection('home')}
          />
        )}
      </main>
      <Footer onBook={goBook} onNavigate={goSection} faq={isClient && view === 'turfs'} />
      {authOpen && (
        <div className="authOverlay" role="dialog" aria-modal="true" aria-label="Log in">
          <Auth onLogin={login} onClose={closeAuth} reason={authReason}
            onForgot={() => { closeAuth(); navigateTo('/forgot-password'); }} />
        </div>
      )}
    </>
  );
}

// Short entry animation: the turf background + football, then a kick reveals the main page.
function Intro({ onDone }) {
  const [kick, setKick] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const finished = useRef(false);
  const done = () => {
    if (finished.current) return;
    finished.current = true;
    setLeaving(true);
    window.setTimeout(onDone, 420);
  };

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const id = setTimeout(() => setKick(true), reduce ? 250 : 1200);
    return () => clearTimeout(id);
  }, []);

  return (
    <div className={'authWrap introWrap' + (leaving ? ' isLeaving' : '')}>
      <LoginVideo />
      <Bgm />
      <AuthCaption />
      <div className="ball3dSlot"><Ball3D kick={kick} onDone={done} /></div>
      <button type="button" className="introSkip" onClick={done}>Skip intro →</button>
    </div>
  );
}

function Auth({ onLogin, onClose, reason = '', onForgot }) {
  const [reg, setReg] = useState(false);
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [win, setWin] = useState(null);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [showServer, setShowServer] = useState(false);
  const [botToken, setBotToken] = useState('');
  const [botReset, setBotReset] = useState(0);
  const [website, setWebsite] = useState('');
  const [apiBase, setApiBase] = useState(() => localStorage.getItem('turf_api_base') || '');
  const [savedBase, setSavedBase] = useState('');
  const checks = PW_RULES.map(([label, test]) => ({ label, ok: test(f.password) }));
  const strong = checks.every((c) => c.ok);
  const set = (k) => (e) => {
    const v = k === 'phone' ? digits(e.target.value) : e.target.value;
    setF((prev) => ({ ...prev, [k]: v }));
    if (err) setErr('');
  };
  const switchMode = () => {
    setReg(!reg);
    setErr('');
    setNotice('');
    setBotToken('');
    setBotReset((n) => n + 1);
    setWebsite('');
    setF((prev) => ({ ...prev, password: '', confirm: '' }));
  };
  const validate = () => {
    const name = f.name.trim().replace(/\s+/g, ' ');
    const email = f.email.trim();
    if (reg) {
      const nErr = nameProblem(name);
      if (nErr) return nErr;
      if (email.length > 254 || !EMAIL_RE.test(email)) return 'Enter a valid email address.';
      if (!PHONE_RE.test(f.phone)) return 'Enter a valid 11-digit phone number (01XXXXXXXXX).';
      if (!strong) return 'Password must meet all five requirements below.';
      if (f.password !== f.confirm) return 'Passwords do not match.';
    } else if (!email || !f.password) {
      return 'Enter your email and password.';
    } else if (f.phone && !PHONE_RE.test(f.phone)) {
      return 'Enter a valid 11-digit phone number (01XXXXXXXXX).';
    }
    return '';
  };
  const submit = async (e) => {
    e.preventDefault();
    const problem = validate();
    if (problem) { setErr(problem); return; }
    if (TURNSTILE_ENABLED && !botToken) { setErr('Complete the bot check before continuing.'); return; }
    if (website) { setErr('Invalid request.'); return; }
    setErr('');
    setNotice('');
    setBusy(true);
    try {
      if (supabaseConfigured) {
        const email = f.email.trim();
        let session;
        if (reg) {
          const { data, error } = await supabase.auth.signUp({
            email,
            password: f.password,
            options: {
              data: { name: f.name.trim().replace(/\s+/g, ' '), phone: f.phone, role: 'client' },
              emailRedirectTo: window.location.origin,
            },
          });
          if (error) throw error;
          if (!data.session) {
            setNotice('Account created. Check your email to confirm it, then log in.');
            setReg(false);
            return;
          }
          session = data.session;
        } else {
          const { data, error } = await supabase.auth.signInWithPassword({ email, password: f.password });
          if (error) throw error;
          session = data.session;
        }
        const bridged = await api('/auth/supabase', { method: 'POST', body: { access_token: session.access_token } });
        setWin({ user: { ...bridged.user, email, supabaseUid: session.user.id } });
      } else {
        const body = reg
          ? { name: f.name.trim().replace(/\s+/g, ' '), email: f.email.trim(), phone: f.phone, password: f.password, turnstile_token: botToken, website }
          : { email: f.email.trim(), phone: f.phone, password: f.password, turnstile_token: botToken, website };
        setWin(await api(reg ? '/auth/register' : '/auth/login', { method: 'POST', body }));
      }
    } catch (x) {
      setErr(/invalid login credentials/i.test(x.message) ? 'Wrong email or password.' : x.message);
      setBotToken('');
      setBotReset((n) => n + 1);
    } finally { setBusy(false); }
  };
  const saveBase = () => {
    const clean = apiBase.trim().replace(/\/$/, '');
    if (clean) localStorage.setItem('turf_api_base', clean);
    else localStorage.removeItem('turf_api_base');
    setApiBase(clean);
    setSavedBase(clean);
  };
  return (
    <div className="authWrap">
    {onClose && <button type="button" className="authClose" onClick={onClose} aria-label="Close login">×</button>}
    <LoginVideo />
    <Bgm />
    <AuthCaption />
    <div className="authSide">
    <Ball3D busy={busy} kick={!!win} onDone={() => onLogin(win)} />
    <form className="card auth" onSubmit={submit} noValidate>
      {reason && <p className="authReason">{reason}</p>}
      <h2>{reg ? 'Create your account' : 'Welcome back'}</h2>
      {reg && (
        <input
          placeholder="User Name"
          value={f.name}
          onChange={set('name')}
          autoComplete="name"
          maxLength={60}
          aria-label="User Name"
        />
      )}
      <input className="honeypot" type="text" name="contact_time" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" />
      <input
        type="email"
        placeholder="Email"
        value={f.email}
        onChange={set('email')}
        autoComplete={reg ? 'email' : 'username'}
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={254}
        aria-label="Email"
      />
      <input
        type="tel"
        placeholder={reg ? 'Phone number (01XXXXXXXXX)' : 'Phone number used at registration'}
        value={f.phone}
        onChange={set('phone')}
        autoComplete="tel-national"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={11}
        aria-label="Phone number"
        aria-describedby={f.phone ? 'phoneHint' : undefined}
      />
      {f.phone && (
        <p id="phoneHint" className={'authHint ' + (PHONE_RE.test(f.phone) ? 'ok' : 'bad')}>
          {PHONE_RE.test(f.phone) ? '✓ Valid phone number' : 'Numbers only — 11 digits, starting with 01'}
        </p>
      )}
      <input
        type="password"
        placeholder={reg ? 'Create a strong password' : 'Password'}
        value={f.password}
        onChange={set('password')}
        autoComplete={reg ? 'new-password' : 'current-password'}
        maxLength={72}
        aria-describedby={reg ? 'pwRules' : undefined}
        aria-label="Password"
      />
      {!reg && onForgot && (
        <button type="button" className="authForgot" onClick={onForgot}>Forgot password?</button>
      )}
      {reg && (
        <>
          <ul id="pwRules" className={'pwRules' + (strong ? ' strong' : '')} aria-live="polite">
            {checks.map((c) => (
              <li key={c.label} className={c.ok ? 'ok' : ''}>
                <span aria-hidden="true">{c.ok ? '✓' : '○'}</span>{c.label}
              </li>
            ))}
          </ul>
          <input
            type="password"
            placeholder="Confirm password"
            value={f.confirm}
            onChange={set('confirm')}
            autoComplete="new-password"
            maxLength={72}
            aria-label="Confirm password"
          />
          {f.confirm && (
            <p className={'authHint ' + (f.password === f.confirm ? 'ok' : 'bad')}>
              {f.password === f.confirm ? '✓ Passwords match' : 'Passwords do not match'}
            </p>
          )}
          <p className="authPolicy">Client account. Stored as a secure hash — we never keep your password in plain text.</p>
        </>
      )}
      <BotCheck onToken={setBotToken} resetKey={botReset} />
      {notice && <p className="msg" role="status">{notice}</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="primary" disabled={busy || !!win}>{busy || win ? 'Kicking off…' : reg ? 'Create account' : 'Log in'}</button>
      <a onClick={switchMode}>{reg ? 'Have an account? Log in' : 'New here? Register'}</a>
    </form>
    <div className="serverCfg">
      <button type="button" className="serverCfgToggle" onClick={() => setShowServer(!showServer)}>
        ⚙ Server settings{apiBase ? ` · ${apiBase}` : ''}
      </button>
      {showServer && (
        <div className="card serverCfgPanel">
          <label htmlFor="apiBase">Server address</label>
          <input id="apiBase" value={apiBase} autoCapitalize="none" spellCheck={false}
            placeholder="Leave empty to use this site's server"
            onChange={(e) => { setApiBase(e.target.value); setSavedBase(''); }} />
          <p>Leave this empty normally — the site then calls the API on the same server.<br />Only set an address when the API runs elsewhere, e.g. <b>http://192.168.1.50:4000</b>.</p>
          <div className="row">
            <button type="button" onClick={() => { setApiBase(''); setSavedBase(''); }}>Use default</button>
            <button type="button" className="primary" onClick={saveBase}>Save</button>
          </div>
          {savedBase && <p className="authHint ok">✓ Saved · {savedBase || 'browser default'}</p>}
        </div>
      )}
    </div>
    </div>
    </div>
  );
}

// ---------- standalone password recovery pages ----------
function ForgotPassword({ onHomeLogin }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [status, setStatus] = useState({ kind: '', text: '' });
  const [botToken, setBotToken] = useState('');
  const [botReset, setBotReset] = useState(0);
  const [website, setWebsite] = useState('');
  const emailRef = useRef(null);
  const messageRef = useRef(null);

  useEffect(() => {
    applySavedFontColor();
    emailRef.current?.focus();
  }, []);
  useEffect(() => { if (status.text) messageRef.current?.focus(); }, [status]);

  const submit = async (event) => {
    event.preventDefault();
    const value = email.trim();
    if (!value || value.length > 254 || !EMAIL_RE.test(value)) {
      setStatus({ kind: 'error', text: 'Enter a valid email address.' });
      return;
    }
    if (TURNSTILE_ENABLED && !botToken) {
      setStatus({ kind: 'error', text: 'Complete the bot check before continuing.' });
      return;
    }
    if (website) { setStatus({ kind: 'error', text: 'Invalid request.' }); return; }
    setBusy(true);
    setStatus({ kind: '', text: '' });
    try {
      if (supabaseConfigured) {
        const { error } = await supabase.auth.resetPasswordForEmail(value, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setSent(true);
        setStatus({ kind: 'ok', text: RESET_MESSAGE });
      } else {
        const data = await api('/auth/forgot-password', {
          method: 'POST', body: { email: value, turnstile_token: botToken, website },
        });
        setSent(true);
        setStatus({ kind: 'ok', text: data.message || RESET_MESSAGE });
      }
    } catch (error) {
      setStatus({ kind: 'error', text: error.message });
      setBotToken('');
      setBotReset((n) => n + 1);
    } finally { setBusy(false); }
  };

  return (
    <div className="authWrap pwPage">
      <LoginVideo />
      <Bgm />
      <AuthCaption />
      <form className="card auth" onSubmit={submit} noValidate>
        <h2>Forgot your password?</h2>
        <p className="pwLead">Enter your email and we&apos;ll send you a link to reset your password.</p>
        <label className="pwLabel" htmlFor="forgotEmail">Email address</label>
        <input id="forgotEmail" ref={emailRef} type="email" value={email}
          onChange={(e) => { setEmail(e.target.value); if (status.kind === 'error') setStatus({ kind: '', text: '' }); }}
          autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
          maxLength={254} placeholder="you@example.com" aria-describedby="forgotStatus" />
        <input className="honeypot" type="text" name="contact_time" value={website}
          onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" />
        <BotCheck onToken={setBotToken} resetKey={botReset} />
        <p ref={messageRef} id="forgotStatus" className={'pwStatus' + (status.kind ? ' ' + status.kind : '')}
          role={status.kind === 'error' ? 'alert' : 'status'} aria-live="polite" tabIndex={-1}>
          {status.text || '\u00A0'}
        </p>
        {sent && <p className="authPolicy">Check your inbox and spam folder. The link works for 30 minutes.</p>}
        <button className="primary" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
        {sent && <button type="button" className="authBack"
          onClick={() => { setSent(false); setEmail(''); setWebsite(''); setBotToken(''); setBotReset((n) => n + 1); setStatus({ kind: '', text: '' }); emailRef.current?.focus(); }}>
          Use a different email
        </button>}
        <button type="button" className="authBack" onClick={onHomeLogin}>← Back to log in</button>
      </form>
    </div>
  );
}

function ResetPassword({ onHomeLogin, onSwitch }) {
  const [token] = useState(() => new URLSearchParams(window.location.search).get('token') || '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [status, setStatus] = useState({ kind: '', text: '' });
  const passwordRef = useRef(null);
  const messageRef = useRef(null);
  const checks = PW_RULES.map(([label, test]) => ({ label, ok: test(password) }));
  const strength = checks.filter((check) => check.ok).length;
  const strong = strength === checks.length;
  const strengthLabel = ['Add a password', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'][strength];
  const needsNewLink = (!supabaseConfigured && !token) || /invalid or expired/i.test(status.text);

  useEffect(() => {
    applySavedFontColor();
    if (!supabaseConfigured) {
      if (!token) setStatus({ kind: 'error', text: 'This reset link is invalid or has expired.' });
      else passwordRef.current?.focus();
      return;
    }
    // Supabase's reset link is handled by detectSessionInUrl; it signs the user
    // in for one short recovery session so updateUser can set the new password.
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) passwordRef.current?.focus();
      else setStatus({ kind: 'error', text: 'This reset link is invalid or has expired.' });
    });
  }, [token]);
  useEffect(() => { if (status.text) messageRef.current?.focus(); }, [status]);
  useEffect(() => {
    if (!done) return undefined;
    const timer = window.setTimeout(onHomeLogin, 2000);
    return () => window.clearTimeout(timer);
  }, [done, onHomeLogin]);

  const submit = async (event) => {
    event.preventDefault();
    if (!supabaseConfigured && !token) { setStatus({ kind: 'error', text: 'This reset link is invalid or has expired.' }); return; }
    if (!strong) { setStatus({ kind: 'error', text: 'Password must meet all five requirements below.' }); return; }
    if (password !== confirm) { setStatus({ kind: 'error', text: 'Passwords do not match.' }); return; }
    setBusy(true);
    setStatus({ kind: '', text: '' });
    try {
      if (supabaseConfigured) {
        const { data } = await supabase.auth.getSession();
        if (!data.session) { setStatus({ kind: 'error', text: 'This reset link is invalid or has expired.' }); return; }
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
      } else {
        await api('/auth/reset-password', { method: 'POST', body: { token, password } });
      }
      setDone(true);
      setPassword('');
      setConfirm('');
      setStatus({ kind: 'ok', text: 'Password updated. Taking you to log in…' });
    } catch (error) {
      setStatus({ kind: 'error', text: error.message });
    } finally { setBusy(false); }
  };

  const clearError = () => { if (status.kind === 'error') setStatus({ kind: '', text: '' }); };

  return (
    <div className="authWrap pwPage">
      <LoginVideo />
      <Bgm />
      <AuthCaption />
      <form className="card auth" onSubmit={submit} noValidate>
        <h2>Set a new password</h2>
        <p className="pwLead">Choose a strong password you haven&apos;t used here before.</p>
        <div className="pwField">
          <label className="pwLabel" htmlFor="newPassword">New password</label>
          <div className="pwInputWrap">
            <input id="newPassword" ref={passwordRef} type={showPassword ? 'text' : 'password'} value={password}
              onChange={(e) => { setPassword(e.target.value); clearError(); }}
              autoComplete="new-password" maxLength={72} placeholder="New password"
              aria-describedby="pwRules resetStatus" />
            <button type="button" className="pwReveal" onClick={() => setShowPassword((value) => !value)}
              aria-pressed={showPassword} aria-label={showPassword ? 'Hide new password' : 'Show new password'}>
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>
        <div className="pwStrength" aria-hidden="true"><span style={{ width: `${strength * 20}%` }} /></div>
        <p className="pwStrengthLabel" aria-live="polite">{strengthLabel}</p>
        <ul id="pwRules" className={'pwRules' + (strong ? ' strong' : '')} aria-live="polite">
          {checks.map((check) => (
            <li key={check.label} className={check.ok ? 'ok' : ''}>
              <span aria-hidden="true">{check.ok ? '✓' : '○'}</span>{check.label}
            </li>
          ))}
        </ul>
        <div className="pwField">
          <label className="pwLabel" htmlFor="confirmPassword">Confirm password</label>
          <div className="pwInputWrap">
            <input id="confirmPassword" type={showConfirm ? 'text' : 'password'} value={confirm}
              onChange={(e) => { setConfirm(e.target.value); clearError(); }}
              autoComplete="new-password" maxLength={72} placeholder="Confirm password"
              aria-describedby="confirmHint resetStatus" />
            <button type="button" className="pwReveal" onClick={() => setShowConfirm((value) => !value)}
              aria-pressed={showConfirm} aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}>
              {showConfirm ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>
        {confirm && <p id="confirmHint" className={'authHint ' + (password === confirm ? 'ok' : 'bad')}>
          {password === confirm ? '✓ Passwords match' : 'Passwords do not match'}
        </p>}
        <p ref={messageRef} id="resetStatus" className={'pwStatus' + (status.kind ? ' ' + status.kind : '')}
          role={status.kind === 'error' ? 'alert' : 'status'} aria-live="polite" tabIndex={-1}>
          {status.text || '\u00A0'}
        </p>
        {needsNewLink && <button type="button" className="authBack pwRequestNew" onClick={() => onSwitch('/forgot-password')}>
          Request a new reset link
        </button>}
        <button className="primary" disabled={busy || done || !token}>
          {busy ? 'Updating…' : done ? 'Password updated' : 'Set new password'}
        </button>
        <button type="button" className="authBack" onClick={onHomeLogin}>← Back to log in</button>
      </form>
    </div>
  );
}

function Turfs({ user, onRequireLogin, page = 'home', onBack }) {
  const [turfs, setTurfs] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setError('');
    setTurfs(null);
    const request = supabaseConfigured
      ? supabase.from('turfs').select('*').order('id', { ascending: false })
          .then(({ data, error: dbError }) => {
            if (dbError) throw dbError;
            return data || [];
          })
      : api('/turfs');
    request
      .then((rows) => { if (alive) setTurfs(rows); })
      .catch((e) => { if (alive) { setError(e.message); setTurfs([]); } });
    return () => { alive = false; };
  }, [attempt]);
  if (error) return (
    <div className="err" role="alert">
      <p>{error}</p>
      <button type="button" className="primary" onClick={() => setAttempt((n) => n + 1)}>Retry</button>
    </div>
  );
  if (!turfs) return <p>Loading turf…</p>;
  if (!turfs.length) return <p>No turfs yet.</p>;
  const fixed = turfs.find((t) => (t.name || '').trim().toLowerCase() === MAIN_TURF.toLowerCase()) || turfs[0];
  return <TurfPage turf={fixed} user={user} onRequireLogin={onRequireLogin} page={page} onBack={onBack} />;
}

function TurfPage({ turf, user, onRequireLogin, page = 'home', onBack }) {
  const [format, setFormat] = useState(null);
  const [cfg, setCfg] = useState({});
  const [modes, setModes] = useState({});
  const [ym, setYm] = useState(today().slice(0, 7));
  const [date, setDate] = useState(today());
  const [taken, setTaken] = useState([]);
  const [cart, setCart] = useState([]);
  const [paying, setPaying] = useState(false);
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [rates, setRates] = useState(false);
  const [method, setMethod] = useState('bkash');
  const [trx, setTrx] = useState('');
  const [msg, setMsg] = useState('');
  const [code, setCode] = useState('');
  const [applied, setApplied] = useState('');
  const [quote, setQuote] = useState(null);
  const [cErr, setCErr] = useState('');
  const [botToken, setBotToken] = useState('');
  const [botReset, setBotReset] = useState(0);
  const [website, setWebsite] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingSuccess, setBookingSuccess] = useState(false);
  const [changedSlots, setChangedSlots] = useState([]);
  const previousTaken = useRef(null);
  const availabilityTimer = useRef(null);
  const bookingPage = page === 'book';
  const amenitiesPage = page === 'amenities';
  const homePage = page === 'home';
  const dur = turf.slot_minutes || 60;
  const priceRates = cfg.rates || DEFAULT_RATES;
  const FORMATS = [
    { id: '5v5', label: '5-a-side (10 players)', day: priceRates['5v5']?.day ?? 1200, peak: priceRates['5v5']?.peak ?? 1500 },
    { id: '7v7', label: '7-a-side (14 players)', day: priceRates['7v7']?.day ?? 1400, peak: priceRates['7v7']?.peak ?? 1700 },
  ];
  const selectedFormat = FORMATS.find((f) => f.id === format) || null;
  const formatChosen = !!selectedFormat;
  const bookingLastDate = (() => { const d = new Date(`${today()}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 2); return d.toISOString().slice(0, 10); })();
  const slotPrice = (m) => (selectedFormat ? rateFor(priceRates, format, m) : 0);
  const load = () => (supabaseConfigured
    ? supabase.rpc('get_taken_slots', { p_turf_id: Number(turf.id), p_date: date })
        .then(({ data, error: dbError }) => {
          if (dbError) throw dbError;
          return (data || []).map((x) => (typeof x === 'number' ? x : x.start_min));
        })
    : api(`/turfs/${turf.id}/slots?date=${date}`).then((r) => r.map((x) => x.start_min))
  ).then((nextTaken) => {
    const previous = previousTaken.current;
    if (previous) {
      const changed = [...new Set([...previous, ...nextTaken])].filter((minute) => previous.includes(minute) !== nextTaken.includes(minute));
      if (changed.length) {
        setChangedSlots(changed);
        clearTimeout(availabilityTimer.current);
        availabilityTimer.current = setTimeout(() => setChangedSlots([]), 1000);
      }
    }
    previousTaken.current = nextTaken;
    setTaken(nextTaken);
  });
  useEffect(() => {
    api('/config').then(setCfg).catch(() => {});
    const monthRequest = supabaseConfigured
      ? supabase.from('turf_months').select('month, mode').eq('turf_id', Number(turf.id))
          .then(({ data, error: dbError }) => {
            if (dbError) throw dbError;
            return data || [];
          })
      : api(`/turfs/${turf.id}/months`);
    monthRequest.then((r) => setModes(Object.fromEntries(r.map((x) => [x.month, x.mode])))).catch(() => {});
  }, []);
  useEffect(() => {
    previousTaken.current = null;
    load();
    const refresh = window.setInterval(load, 15000);
    return () => { window.clearInterval(refresh); clearTimeout(availabilityTimer.current); };
  }, [date]);

  const mode = modes[ym] || 'open';
  const pickMonth = (k) => { if (!formatChosen) return; setYm(k); setDate(daysOf(k)[0]); setMsg(''); setBookingSuccess(false); };
  const pickDate = (d) => { if (!formatChosen) return; setDate(d); setMsg(''); setBookingSuccess(false); };
  const status = (m) => (taken.includes(m) ? 'booked' : date === today() && m <= nowMin() ? 'past' : date > bookingLastDate ? 'too-far' : 'open');
  const all = slotsOf(turf);
  const shown = onlyOpen ? all.filter((m) => status(m) === 'open') : all;
  const openCount = all.filter((m) => status(m) === 'open').length;
  const inCart = (m) => cart.some((c) => c.date === date && c.start_min === m);
  const toggle = (m) => {
    if (!formatChosen) return;
    setCart(inCart(m)
      ? cart.filter((c) => !(c.date === date && c.start_min === m))
      : cart.length < 2 ? [...cart, { date, start_min: m }] : cart);
  };
  const lineItems = cart.map((c) => ({ ...c, period: slotPeriod(c.start_min), price: slotPrice(c.start_min) }));
  const total = lineItems.reduce((sum, item) => sum + item.price, 0);
  const dayCount = lineItems.filter((item) => item.period === 'day').length;
  const peakCount = lineItems.filter((item) => item.period === 'peak').length;
  const final = quote ? quote.final : total;
  const resetSelection = () => {
    setCart([]);
    setPaying(false);
    setBookingSuccess(false);
    setTrx('');
    setMsg('');
    setCode('');
    setApplied('');
    setQuote(null);
    setCErr('');
  };
  const chooseFormat = (id) => {
    if (id === format) return;
    setFormat(id);
    resetSelection();
  };
  const check = async (c = code) => {
    setCErr('');
    if (!c.trim()) { setQuote(null); setApplied(''); return; }
    if (!formatChosen || !cart.length) { setCErr('Choose a player format and select at least one slot first.'); return; }
    try {
      setQuote(await api('/coupons/check', { method: 'POST', body: { turf_id: turf.id, slots: cart, coupon_code: c, format } }));
      setApplied(c.trim().toUpperCase());
    } catch (e) { setQuote(null); setApplied(''); setCErr(e.message); }
  };
  const applyCoupon = () => {
    if (!formatChosen) { setCErr('Choose a player format first.'); return; }
    if (!user) { onRequireLogin?.(() => check(), 'Log in to apply your coupon.'); return; }
    check();
  };
  useEffect(() => { if (applied && cart.length && formatChosen) check(applied); else setQuote(null); }, [cart, format]);
  // Show bKash whenever it has a payment number: secure checkout when configured, otherwise manual TrxID.
  const methods = [['bkash', 'bKash'], ['nagad', 'Nagad']].filter(([key]) => key === 'bkash' ? Boolean(cfg.bkash_checkout || cfg.bkash) : Boolean(cfg[key]));
  const cur = methods.find(([k]) => k === method) || methods[0];
  const wa = (turf.phone || '').replace(/\D/g, '').replace(/^0/, '880');

  const startPayment = () => {
    if (!formatChosen) { setMsg('Choose a player format first.'); return; }
    if (!user) {
      onRequireLogin?.(() => setPaying(true), 'Log in to book your slot — your selection is saved.');
      return;
    }
    setPaying(true);
  };

  const book = async () => {
    setBookingSuccess(false);
    if (!formatChosen) { setMsg('Choose a player format first.'); return; }
    if (!user) { onRequireLogin?.(() => book(), 'Log in to confirm your booking.'); return; }
    if (TURNSTILE_ENABLED && !botToken) { setMsg('Complete the bot check before submitting your booking.'); return; }
    if (website) { setMsg('Invalid request.'); return; }
    if (cur?.[0] === 'bkash' && cfg.bkash_checkout) {
      setBookingBusy(true);
      try {
        const session = await api('/payments/bkash/create', { method: 'POST', body: {
          turf_id: turf.id, slots: cart, format, coupon_code: applied,
          turnstile_token: botToken, website,
        } });
        window.location.assign(session.bkashURL);
        return;
      } catch (e) {
        setMsg(e.message);
        setBotToken('');
        setBotReset((n) => n + 1);
        setBookingBusy(false);
        return;
      }
    }
    try {
      if (supabaseConfigured) {
        const perDiscount = quote ? (total - quote.final) / cart.length : 0;
        const rows = cart.map((slot) => ({
          user_id: user.supabaseUid,
          turf_id: Number(turf.id),
          date: slot.date,
          start_min: slot.start_min,
          start_hour: Math.floor(slot.start_min / 60),
          format,
          price: slotPrice(slot.start_min),
          discount: perDiscount,
          coupon_code: applied || null,
          payment_method: cur[0],
          trx_id: trx.toUpperCase(),
          payment_status: 'submitted',
          status: 'pending',
        }));
        const { data: inserted, error: dbError } = await supabase.from('bookings').insert(rows).select('id');
        if (dbError) throw dbError;
        // Keep the old Express dashboards in sync. If that write fails, remove
        // the Supabase rows so the two stores never disagree.
        try {
          await api('/bookings', { method: 'POST', body: { turf_id: turf.id, slots: cart, payment_method: cur[0], trx_id: trx, coupon_code: applied, format, turnstile_token: botToken, website } });
        } catch (mirrorError) {
          await supabase.from('bookings').delete().in('id', inserted.map((row) => row.id));
          throw mirrorError;
        }
      } else {
        await api('/bookings', { method: 'POST', body: { turf_id: turf.id, slots: cart, payment_method: cur[0], trx_id: trx, coupon_code: applied, format, turnstile_token: botToken, website } });
      }
      setMsg(`Request sent for ${cart.length} slot(s) (${selectedFormat.label}). Our manager will check your payment and confirm shortly.`);
      setBookingSuccess(true);
      setCart([]); setPaying(false); setTrx(''); setCode(''); setApplied(''); setQuote(null);
        setBotToken(''); setBotReset((n) => n + 1);
    } catch (e) { setMsg(e.message); setBotToken(''); setBotReset((n) => n + 1); }
    finally { setBookingBusy(false); }
    load();
  };

  const lockedStyle = formatChosen ? undefined : { opacity: 0.55 };

  return (
    <>
      {bookingPage && (
        <div className="bookPageBar">
          <div>
            <span className="bookPageKicker">Reserve your pitch</span>
            <h1>Book a slot</h1>
            <p>Choose your player format first, then pick a date and time slots to continue to payment.</p>
          </div>
          <button type="button" className="backHome" onClick={onBack}>← Back to home</button>
        </div>
      )}
      <div className={'card hero turfHero' + (bookingPage ? ' compact' : '')} id="amenities">
        {homePage && <HeroCardShuffle title={turf.name || 'Nahid Turf'} />}
        <img className="logo" src={turf.image || PLACEHOLDER} onError={fallback} alt="" />
        <div className="grow">
          <h2>{turf.name}</h2>
          <p>📍 {turf.location}</p>
          {turf.phone && <p>📞 {turf.phone}</p>}
          <div className="chips">{chips(turf).map((c) => <span key={c} className="chip">{c}</span>)}</div>
        </div>
        <div className="row">
          {!amenitiesPage && <button onClick={() => setRates(!rates)}>Rate chart</button>}
          {turf.phone && <a className="btn" href={`tel:${turf.phone}`}>Call</a>}
          {turf.phone && <a className="btn wa" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">WhatsApp</a>}
        </div>
      </div>

      {!amenitiesPage && !user && (
        <div className="banner">
          <b>No login needed to browse.</b> Choose a player format and pick your slots now — you only log in when you continue to payment.
        </div>
      )}

      {(rates || amenitiesPage) && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>Player format pricing</h3>
          <div className="tableWrap" role="region" aria-label="Player format pricing" tabIndex={0}>
            <table>
              <thead><tr>
                <th>Format</th><th>Players</th>
                <th>Day <small>06:00–16:59</small></th>
                <th>Floodlight <small>17:00–05:59</small></th>
              </tr></thead>
              <tbody>
                {FORMATS.map((f) => (
                  <tr key={f.id} style={format === f.id ? { background: 'var(--color-surface)' } : undefined}>
                    <td data-label="Format">{f.label.split(' (')[0]}</td>
                    <td data-label="Players">{f.label.match(/\(([^)]+)\)/)?.[1] || ''}</td>
                    <td data-label="Day"><b>৳{f.day}</b></td>
                    <td data-label="Floodlight"><b>৳{f.peak}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="bookNote" style={{ marginTop: 10 }}>
            Per {dur}-minute slot. Floodlight pricing applies from 5 PM through 5:59 AM,
            including post-midnight slots (the turf day runs 6 AM to 6 AM).
            {selectedFormat ? <> <b>{selectedFormat.label}</b> selected — the exact rate is shown on every slot.</> : ' Select a format in the booking section to see exact slot prices.'}
          </p>
        </div>
      )}

      {!amenitiesPage && (
      <div className="card" id="book" style={{ marginTop: 16 }}>
        <h3 style={{ marginTop: 0 }}>Step 1: Choose player format</h3>
        <p className="bookNote" style={{ marginTop: 0 }}>Select the match format first. Booking options below stay visible but cannot be selected until you choose a format.</p>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          {FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={format === f.id ? 'primary' : ''}
              onClick={() => chooseFormat(f.id)}
              aria-pressed={format === f.id}
              style={{ flex: '1 1 220px', minWidth: 0, textAlign: 'left' }}
            >
              <b>{f.label}</b><br />
              <span>Day ৳{f.day} · Floodlight ৳{f.peak} per slot</span>
            </button>
          ))}
        </div>
        {selectedFormat ? (
          <div className="banner" style={{ marginTop: 12 }}>
            <b>{selectedFormat.label}</b> selected. Day slots <b>৳{selectedFormat.day}</b> · Floodlight slots <b>৳{selectedFormat.peak}</b> per {dur} min — the exact rate is shown on every slot below.
          </div>
        ) : (
          <div className="banner warn" style={{ marginTop: 12 }}>
            Choose <b>5-a-side (10 players)</b> or <b>7-a-side (14 players)</b> to unlock date and time selection.
          </div>
        )}

        <div aria-disabled={!formatChosen} style={lockedStyle}>
          <h3 style={{ marginBottom: 0 }}>Select date</h3>
          <div className="strip">
            {monthKeys(4).map((k) => (
              <button key={k} type="button" disabled={!formatChosen} className={'day wide' + (k === ym ? ' picked' : '')} onClick={() => pickMonth(k)}>
                <b style={{ fontSize: 15 }}>{monthName(k)}</b><small>{MODE_LABEL[modes[k] || 'open']}</small>
              </button>
            ))}
          </div>
          <div className="strip">
            {daysOf(ym).map((d) => (
              <button key={d} type="button" disabled={!formatChosen} className={'day' + (d === date ? ' picked' : '')} onClick={() => pickDate(d)}>
                <small>{new Date(d + 'T00:00:00Z').toLocaleString('en', { weekday: 'short', timeZone: 'UTC' })}</small>
                <b>{d.slice(8)}</b>
              </button>
            ))}
          </div>

          <div className="banner">
            <b>Turf day rule:</b> the turf day runs 6 AM to 6 AM. Slots after midnight belong to the date you pick (marked "Late night, same date"), and the date only changes at 6 AM.
          </div>
          {date > bookingLastDate && <div className="banner warn">You can browse this date, but online booking is available only for today and the next 2 days. Choose a nearer date to book.</div>}
          {mode === 'preview' && <div className="banner warn">Trial preview: you can look at this month, but online booking is not open yet.</div>}

          {mode === 'closed' ? <p><b>This month is closed.</b></p> : (
            <>
              <div className="row" style={{ marginBottom: 6 }}>
                <button type="button" disabled={!formatChosen} className={onlyOpen ? 'primary' : ''} onClick={() => setOnlyOpen(true)}>Available only ({openCount})</button>
                <button type="button" disabled={!formatChosen} className={!onlyOpen ? 'primary' : ''} onClick={() => setOnlyOpen(false)}>All slots ({all.length})</button>
              </div>
              {!shown.length && <p>No available slots on this date.</p>}
              {cart.length > 0 && <p className="bookNote">Select up to 2 slots per booking. You can choose slots on different dates.</p>}
              <div className="slots">
                {shown.map((m) => {
                  const st = status(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={!formatChosen || st !== 'open' || mode !== 'open' || (!inCart(m) && cart.length >= 2)}
                      className={'slot ' + st + (inCart(m) ? ' picked' : '') + (changedSlots.includes(m) ? ' availabilityChanged' : '')}
                      onClick={() => toggle(m)}
                    >
                      <span className={'badge ' + st}>{st === 'open' ? 'OPEN' : st === 'too-far' ? 'NOT BOOKABLE' : st.toUpperCase()}</span>
                      <span className="per">
                        <span className={'periodBadge ' + slotPeriod(m)}>{PERIOD_LABEL[slotPeriod(m)]}</span>
                        {m >= 1440 ? ' · Late night, same date' : ''}
                      </span>
                      <b>{span(m, dur)}</b>
                      <span className="price">৳{selectedFormat ? slotPrice(m) : '—'} · <b>{inCart(m) ? '✓ Added' : '+ Add'}</b></span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {cart.length > 0 && formatChosen && (
          <div className="payBox">
            <h4>Your selection ({cart.length} slot{cart.length > 1 ? 's' : ''})</h4>
            <p className="bookNote" style={{ marginTop: 0 }}><b>{selectedFormat.label}</b> · Day ৳{selectedFormat.day} / Floodlight ৳{selectedFormat.peak} per {dur} min</p>
            <div className="chips">
              {lineItems.map((c) => (
                <span key={c.date + c.start_min} className="chip">
                  {c.date.slice(5)} · {span(c.start_min, dur)} · {PERIOD_LABEL[c.period]} ৳{c.price} <a onClick={() => setCart(cart.filter((x) => x !== c))}>✕</a>
                </span>
              ))}
            </div>
            <p className="bookNote">{(dayCount > 0 ? `${dayCount} Day × ৳${selectedFormat.day}` : '')}{(dayCount > 0 && peakCount > 0 ? ' + ' : '')}{(peakCount > 0 ? `${peakCount} Floodlight × ৳${selectedFormat.peak}` : '')}</p>
            <div className="row">
              <input placeholder="Coupon code (optional)" value={code} onChange={(e) => setCode(e.target.value)} />
              <button type="button" onClick={applyCoupon}>Apply</button>
            </div>
            {cErr && <p className="err">{cErr}</p>}
            <p><b>Total: ৳{total}</b>{quote && <> · Coupon {applied} −৳{quote.discount} · <b>You pay ৳{quote.final}</b></>}</p>
            {!paying ? (
              <>
                <button type="button" className="primary" onClick={startPayment}>{user ? 'Continue to payment' : 'Log in to book'}</button>
                {!user && <p className="bookNote">Your slot selection is kept while you log in.</p>}
              </>
            ) : cur ? (
              <>
                <select value={cur[0]} onChange={(e) => setMethod(e.target.value)}>
                  {methods.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </select>
                <p className="bookNote">
                  Paying for <b>{selectedFormat.label}</b>:{' '}
                  {dayCount > 0 ? `${dayCount} Day × ৳${selectedFormat.day}` : ''}
                  {dayCount > 0 && peakCount > 0 ? ' + ' : ''}
                  {peakCount > 0 ? `${peakCount} Floodlight × ৳${selectedFormat.peak}` : ''} = <b>৳{total}</b>.
                </p>
                <input className="honeypot" type="text" name="contact_time" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" />
                <BotCheck onToken={setBotToken} resetKey={botReset} />
              {cur[0] === 'bkash' && cfg.bkash_checkout ? (
                <>
                  <p>Continue to bKash’s secure checkout. We confirm the booking only after bKash verifies payment.</p>
                    <button type="button" className="primary" disabled={bookingBusy || (TURNSTILE_ENABLED && !botToken)} onClick={book}>{bookingBusy ? 'Connecting to bKash…' : 'Pay with bKash'}</button>
                </>
              ) : (
                <>
                  <ol>
                    <li>Open {cur[1]} and choose <b>Send Money</b>.</li>
                    <li>Send <b>৳{final}</b> (one payment for all slots) to <b>{cfg[cur[0]]}</b>.</li>
                    <li>Paste the Transaction ID (TrxID) from the {cur[1]} message below.</li>
                  </ol>
                  <input placeholder="Transaction ID (TrxID)" value={trx} onChange={(e) => setTrx(e.target.value)} />
                  <button type="button" className="primary" disabled={bookingBusy || (TURNSTILE_ENABLED && !botToken)} onClick={book}>{bookingBusy ? 'Submitting…' : 'Submit TrxID'}</button>
                </>
              )}
              </>
            ) : <p className="err">Payments are not set up yet.</p>}
          </div>
        )}
        {msg && <p className={'msg' + (bookingSuccess ? ' bookingSuccess' : '')} role="status">{msg}</p>}
      </div>
      )}

      {homePage && <><ReviewWall user={user} onRequireLogin={onRequireLogin} /><Faq /></>}
    </>
  );
}

// ---------- separate pages (each reuses the existing home-page sections) ----------
function ReviewWall({ user, onRequireLogin }) {
  const [reviews, setReviews] = useState([]);
  const [ratingFilter, setRatingFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [eligible, setEligible] = useState([]);
  const [photos, setPhotos] = useState(GALLERY_ITEMS.filter((item) => item.type === 'photo').slice(0, 3));
  const [bookingId, setBookingId] = useState('');
  const [photoBookingId, setPhotoBookingId] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [photoFiles, setPhotoFiles] = useState([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const query = search.trim().toLocaleLowerCase();
  const filteredReviews = reviews.filter((review) =>
    (ratingFilter === 'all' || review.rating === Number(ratingFilter))
    && (!query || [review.player_name, review.turf_name, review.created_at, review.comment]
      .some((value) => String(value || '').toLocaleLowerCase().includes(query)))
  );
  const refresh = () => api('/reviews').then(setReviews).catch(() => {});
  const refreshEligible = () => {
    if (user?.role !== 'client') { setEligible([]); return; }
    api('/reviews/eligible').then((items) => { setEligible(items); setBookingId((old) => items.some((item) => String(item.booking_id) === old) ? old : String(items[0]?.booking_id || '')); }).catch(() => setEligible([]));
  };
  useEffect(() => {
    refresh();
    api('/gallery').then((result) => {
      const realPhotos = (result?.items || []).filter((item) => item.type === 'photo').slice(0, 3);
      if (realPhotos.length) setPhotos(realPhotos);
    }).catch(() => {});
  }, []);
  useEffect(() => { refreshEligible(); }, [user?.id, user?.role]);
  const sendPhotos = async (targetBookingId, files) => {
    const failed = [];
    for (const file of files) {
      try { await uploadReviewPhoto(targetBookingId, file); }
      catch { failed.push(file); }
    }
    setPhotoFiles(failed);
    if (failed.length) setMessage(`${files.length - failed.length} photo(s) uploaded. ${failed.length} could not upload; try again or remove them.`);
    else { setMessage('Your review and photos are posted. Thanks for sharing!'); setPhotoBookingId(''); }
    await refresh();
  };
  const retryPhotos = async () => {
    setBusy(true); setError(''); setMessage('Uploading your photos…');
    try { await sendPhotos(photoBookingId, photoFiles); }
    finally { setBusy(false); }
  };
  const submit = async (event) => {
    event.preventDefault();
    if (!user) { onRequireLogin?.(() => {}, 'Log in to leave feedback about a completed match.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      if (photoBookingId && photoFiles.length) {
        await sendPhotos(photoBookingId, photoFiles);
      } else {
        await api('/reviews', { method: 'POST', body: { booking_id: Number(bookingId), rating, comment } });
        setComment(''); setPhotoBookingId(bookingId);
        setMessage('Thanks for your review. Uploading your photos…');
        if (photoFiles.length) await sendPhotos(bookingId, photoFiles);
        else setMessage('Thanks for sharing feedback about your match.');
        await Promise.all([refresh(), refreshEligible()]);
      }
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const choosePhotos = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length > 3) { setError('Choose up to 3 photos for one review.'); return; }
    if (files.some((file) => file.type && !file.type.startsWith('image/'))) { setError('Choose image files only.'); return; }
    if (files.some((file) => file.size > 8 * 1024 * 1024)) { setError('Each photo must be 8 MB or smaller.'); return; }
    setError(''); setPhotoFiles(files);
  };
  return (
    <section className="reviewWall" aria-labelledby="reviewsTitle">
      <div className="reviewWallHead">
        <span className="faqKicker">Played here lately?</span>
        <h2 id="reviewsTitle">Real matches, <em>real feedback.</em></h2>
        <p>Recent reviews come from players with completed, confirmed bookings.</p>
      </div>
      <div className="reviewPhotoStrip" aria-label="Photos of the turf">
        {photos.map((photo) => <figure key={photo.id}><img src={photo.src?.startsWith('/api/') ? apiBase() + photo.src : photo.src} alt={photo.title || 'Nahid Turf matchday photo'} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = '/turf-placeholder.svg'; }} /><figcaption>{photo.title || 'Matchday at Nahid Turf'}</figcaption></figure>)}
      </div>
      <div className="reviewWallContent">
        <div className="reviewList" aria-live="polite">
          {reviews.length > 0 && <div className="clientReviewControls">
            <label>Rating <select value={ratingFilter} onChange={(event) => setRatingFilter(event.target.value)}>
              <option value="all">All ratings</option>{[5, 4, 3, 2, 1].map((stars) => <option value={stars} key={stars}>{stars} star{stars === 1 ? '' : 's'}</option>)}
            </select></label>
            <label className="clientReviewSearch">Search reviews <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Player, date, or words…" /></label>
            <span>{filteredReviews.length} of {reviews.length}</span>
          </div>}
          {filteredReviews.length ? filteredReviews.map((review) => <article className="reviewCard" key={review.id}>
            <div className="reviewStars" aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}<span>{'★'.repeat(5 - review.rating)}</span></div>
            <p>“{review.comment}”</p>
            {!!review.photos?.length && <div className="reviewCardPhotos">{review.photos.map((photo) => <a href={apiBase() + photo.url} target="_blank" rel="noreferrer" key={photo.id}><img src={apiBase() + photo.url} alt={`Photo attached to ${review.player_name}'s review`} loading="lazy" /></a>)}</div>}
            <small>{review.player_name} · {review.turf_name}</small>
          </article>) : reviews.length ? <p className="reviewEmpty">No reviews match these filters.</p> : <p className="reviewEmpty">No player reviews yet. Be the first after your match.</p>}
        </div>
        <form className="reviewForm" onSubmit={submit}>
          <h3>Leave a review</h3>
          {user?.role !== 'client' ? <><p>Log in as a player to review a completed match.</p><button type="button" className="primary" onClick={() => onRequireLogin?.(() => {}, 'Log in to leave feedback about a completed match.')}>Log in to review</button></> : photoBookingId && photoFiles.length ? <><p>Your review is posted. Retry uploading the photos that did not finish.</p><button type="button" className="primary" disabled={busy} onClick={retryPhotos}>{busy ? 'Uploading…' : 'Retry photo upload'}</button><button type="button" onClick={() => { setPhotoFiles([]); setPhotoBookingId(''); }}>Discard remaining photos</button></> : eligible.length ? <>
            <label htmlFor="reviewBooking">Completed match</label>
            <select id="reviewBooking" value={bookingId} onChange={(event) => setBookingId(event.target.value)} required>
              {eligible.map((item) => <option value={item.booking_id} key={item.booking_id}>{item.turf_name} · {item.date}</option>)}
            </select>
            <label htmlFor="reviewRating">Your rating</label>
            <select id="reviewRating" value={rating} onChange={(event) => setRating(Number(event.target.value))}>
              {[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} {value === 1 ? 'star' : 'stars'}</option>)}
            </select>
            <label htmlFor="reviewComment">Feedback</label>
            <textarea id="reviewComment" value={comment} onChange={(event) => setComment(event.target.value)} minLength={8} maxLength={800} required placeholder="How was the pitch and matchday experience?" />
            <label htmlFor="reviewPhotos">Add photos <small>(up to 3, 8 MB each; image formats accepted)</small></label>
            <input id="reviewPhotos" type="file" accept="image/*" multiple onChange={choosePhotos} />
            {!!photoFiles.length && <ul className="reviewPhotoQueue">{photoFiles.map((file, index) => <li key={`${file.name}-${index}`}>{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setPhotoFiles((current) => current.filter((_, i) => i !== index))}>Remove</button></li>)}</ul>}
            <button className="primary" disabled={busy || !bookingId}>{busy ? 'Sending…' : 'Post review'}</button>
          </> : <p>After you play a confirmed booking, you can leave one review for that match.</p>}
          {error && <p className="err" role="alert">{error}</p>}
          {message && <p className="msg" role="status">{message}</p>}
        </form>
      </div>
    </section>
  );
}

function AboutPage() {
  return <Owners />;
}

function ContactPage({ user, onRequireLogin }) {
  const [cfg, setCfg] = useState({});
  useEffect(() => { api('/config').then(setCfg).catch(() => {}); }, []);
  const phone = /^01\d{9}$/.test(cfg.bkash || '') ? cfg.bkash : TURF.phone;
  const pretty = phone.length === 11 ? `${phone.slice(0, 5)}-${phone.slice(5)}` : phone;
  const wa = `https://wa.me/${phone.replace(/\D/g, '').replace(/^0/, '880')}`;
  const maps = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(TURF.address);
  return (
    <>
      <PageBanner img="/media/stadium-night.svg" title="Contact us" sub="Visit the ground, call the team or send a message" />
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Visit &amp; Contact</h3>
        <p>📍 {TURF.address}</p>
        <p>🕒 {TURF.hours}</p>
        <p>📞 <a href={`tel:${phone}`}>{pretty}</a></p>
        <p>✉️ <a href={`mailto:${TURF.email}`}>{TURF.email}</a></p>
        <div className="row" style={{ flexWrap: 'wrap', marginTop: 10 }}>
          <a className="btn" href={maps} target="_blank" rel="noreferrer">Get directions</a>
          <a className="btn wa" href={wa} target="_blank" rel="noreferrer">Chat on WhatsApp</a>
        </div>
      </div>
      <ComplaintBox user={user} onRequireLogin={onRequireLogin} />
    </>
  );
}

function Owners() {
  const [active, setActive] = useState(0);
  const [live, setLive] = useState(false);
  const sectionRef = useRef(null);

  // Start the wheel once, the first time the section scrolls into view
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { setLive(true); return; }
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setLive(true);
      io.disconnect();
    }, { threshold: 0.28 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const rot = live ? -active * 72 : -720;
  const current = OWNERS[active];

  return (
    <section id="owners" ref={sectionRef} className={'ownersSec' + (live ? ' ownerLive' : '')} aria-labelledby="ownersTitle">
      <div className="ownersHead">
        <span className="ownersKicker">The team behind the turf</span>
        <h2 id="ownersTitle">Five owners, <em>one home ground.</em></h2>
        <p>Different roles, same obsession — making every night at Nahid Turf feel like a home game.</p>
      </div>

      <div className="ownerLayout">
        <div className="ownerPanel ownerWheelPanel">
          <div className="ownerPanelHead">
            <span className="ownerPanelKicker">The wheel</span>
            <span className="ownerPanelHint">Tap a face to meet them</span>
          </div>
          <div className="ownerWheel" role="group" aria-label="Owner photo wheel">
            <div className="ownerWheelOrbit" style={{ '--rot': `${rot}deg` }}>
              {OWNERS.map((o, i) => (
                <button
                  key={o.name}
                  type="button"
                  className={'ownerNode' + (active === i ? ' active' : '')}
                  style={{ '--angle': `${i * 72}deg` }}
                  onClick={() => setActive(i)}
                  aria-label={`Show ${o.name}`}
                >
                  <span className="ownerNodeSpin" style={{ transform: `rotate(${-rot}deg)` }}>
                    <span className="ownerNodeFace">
                      <img src={o.photo} alt="" loading="lazy" onError={fallback} />
                    </span>
                  </span>
                </button>
              ))}
            </div>
            <div className="ownerWheelHub" aria-hidden="true">
              <img key={active} className="ownerHubPhoto" src={current.photo} alt="" onError={fallback} />
              <span className="ownerHubBadge">
                <b>{String(active + 1).padStart(2, '0')}</b> / {String(OWNERS.length).padStart(2, '0')}
              </span>
            </div>
          </div>
        </div>

        <div className="ownerPanel ownerListPanel">
          <div className="ownerPanelHead">
            <span className="ownerPanelKicker">The owners</span>
            <span className="ownerPanelHint">{String(OWNERS.length).padStart(2, '0')} people · one team</span>
          </div>
          <div className="ownerList">
            {OWNERS.map((o, i) => (
              <button
                key={o.name}
                type="button"
                className={'ownerRow' + (active === i ? ' active' : '')}
                style={{ '--i': i }}
                onClick={() => setActive(i)}
                aria-pressed={active === i}
              >
                <span className="ownerRowNum">{String(i + 1).padStart(2, '0')}</span>
                <span className="ownerRowText">
                  <span className="ownerRowName">{o.name}</span>
                  <span className="ownerRowRole">{o.role}</span>
                  <span className="ownerRowBio"><span><span className="ownerRowBioText">{o.bio}</span></span></span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Faq() {
  const [open, setOpen] = useState(0);
  return (
    <section id="faq" className="faqSec" aria-labelledby="faqTitle">
      <div className="faqHead">
        <span className="faqKicker">Matchday answers</span>
        <h2 id="faqTitle">Questions, <em>answered.</em></h2>
        <p>Quick answers before you lace up. Still stuck? Call or WhatsApp us — someone is at the turf every day.</p>
      </div>

      <div className="faqList">
        {FAQS.map((f, i) => {
          const isOpen = open === i;
          return (
            <div key={f.q} className={'faqItem' + (isOpen ? ' open' : '')}>
              <h3 className="faqQWrap">
                <button
                  type="button"
                  className="faqQ"
                  onClick={() => setOpen(isOpen ? -1 : i)}
                  aria-expanded={isOpen}
                  aria-controls={`faq-a-${i}`}
                  id={`faq-q-${i}`}
                >
                  <span className="faqNum">{String(i + 1).padStart(2, '0')}</span>
                  <span className="faqQText">{f.q}</span>
                  <span className="faqIcon" aria-hidden="true" />
                </button>
              </h3>
              <div className="faqA" id={`faq-a-${i}`} role="region" aria-labelledby={`faq-q-${i}`} aria-hidden={!isOpen}>
                <div><p>{f.a}</p></div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function MyBookings({ user }) {
  const [rows, setRows] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const oldRows = rows.filter((r) => r.is_old);
  const allOldSelected = oldRows.length > 0 && oldRows.every((r) => selected.has(r.id));
  const selectedOldCount = oldRows.filter((r) => selected.has(r.id)).length;
  const load = async () => {
    if (!supabaseConfigured) { await api('/bookings/mine').then(setRows); return; }
    setLoadError('');
    const [{ data: bookings, error }, turfs] = await Promise.all([
      supabase.from('bookings').select('*').eq('user_id', user?.supabaseUid || '')
        .order('date', { ascending: false }).order('start_min', { ascending: false }),
      api('/turfs').catch(() => []),
    ]);
    if (error) { setLoadError(error.message); setRows([]); return; }
    const lookup = Object.fromEntries(turfs.map((t) => [Number(t.id), t]));
    setRows((bookings || []).map((b) => {
      const turf = lookup[Number(b.turf_id)] || {};
      const minutes = minutesUntilStart(b.date, b.start_min);
      return {
        ...b,
        turf_name: turf.name || 'Nahid Turf',
        turf_location: turf.location || '',
        slot_minutes: turf.slot_minutes || 60,
        is_old: minutes < 0,
        can_cancel: b.status === 'pending' && minutes >= 180,
      };
    }));
  };
  useEffect(() => { load(); }, [user?.supabaseUid]);
  const shareMatch = async (booking) => {
    const details = [
      `⚽ Match at ${booking.turf_name}`,
      `📍 ${booking.turf_location || TURF.address}`,
      `📅 ${booking.date}`,
      `🕒 ${span(booking.start_min, booking.slot_minutes)}`,
      booking.format ? `👥 ${booking.format}` : '',
      `Booking #${booking.id}`,
    ].filter(Boolean).join('\n');
    try {
      if (navigator.share) await navigator.share({ title: `Match at ${booking.turf_name}`, text: details });
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(details);
        alert('Match details copied. Send them to your teammates.');
      } else window.prompt('Copy these match details to share:', details);
    } catch (error) {
      if (error?.name === 'AbortError') return;
      try { await navigator.clipboard.writeText(details); alert('Match details copied. Send them to your teammates.'); }
      catch { window.prompt('Copy these match details to share:', details); }
    }
  };
  const cancel = async (id) => {
    try {
      if (supabaseConfigured) {
        const { error } = await supabase.from('bookings').update({ status: 'cancelled' })
          .eq('id', id).eq('user_id', user?.supabaseUid);
        if (error) throw error;
        try { await api(`/bookings/${id}/cancel`, { method: 'PATCH' }); }
        catch (mirrorError) {
          await supabase.from('bookings').update({ status: 'pending' }).eq('id', id);
          throw mirrorError;
        }
      } else {
        await api(`/bookings/${id}/cancel`, { method: 'PATCH' });
      }
      load();
    } catch (e) { alert(e.message); }
  };
  const toggleSelected = (id) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAllOld = () => setSelected((current) => {
    const next = new Set(current);
    if (allOldSelected) oldRows.forEach((r) => next.delete(r.id));
    else oldRows.forEach((r) => next.add(r.id));
    return next;
  });
  const removeSelected = async () => {
    const ids = [...selected].filter((id) => oldRows.some((r) => r.id === id));
    if (!ids.length || !window.confirm(`Delete ${ids.length} selected past booking${ids.length === 1 ? '' : 's'}?`)) return;
    const results = supabaseConfigured
      ? await (async () => {
          const { error } = await supabase.from('bookings').delete().in('id', ids).eq('user_id', user?.supabaseUid);
          if (error) return ids.map(() => ({ status: 'rejected' }));
          return Promise.allSettled(ids.map((id) => api(`/bookings/${id}`, { method: 'DELETE' })));
        })()
      : await Promise.allSettled(ids.map((id) => api(`/bookings/${id}`, { method: 'DELETE' })));
    const failed = results.filter((result) => result.status === 'rejected');
    setSelected(new Set());
    await load();
    if (failed.length) alert(`${failed.length} booking${failed.length === 1 ? '' : 's'} could not be deleted.`);
  };
  return (
    <>
      <PageBanner img="/media/stadium-night.svg" title="My bookings" sub="Your upcoming and past games" />
      {loadError && <p className="err" role="alert">{loadError}</p>}
      {!!oldRows.length && (
        <div className="bookingBulkActions">
          <label className="bookingMarkAll">
            <input type="checkbox" checked={allOldSelected} onChange={toggleAllOld} />
            <span>Mark All</span>
          </label>
          <span className="bookingSelectedCount" aria-live="polite">{selectedOldCount} selected</span>
          <button className="bookingDeleteSelected" type="button" disabled={!selectedOldCount} onClick={removeSelected}>
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="M3.5 5.5h13M8 5.5V3.8h4v1.7m-6.7 0 .7 10.7h7.9l.7-10.7M8.2 8.3v5.2m3.6-5.2v5.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span>Delete Selected</span>
          </button>
        </div>
      )}
      {!rows.length && <p>No bookings yet.</p>}
      {!!rows.length && (
        <div className="tableWrap" role="region" aria-label="My bookings" tabIndex={0}>
          <table>
            <thead><tr><th></th><th>Turf</th><th>Date</th><th>Time</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="Select">{r.is_old && <input className="bookingRowCheckbox" type="checkbox" aria-label={`Select booking at ${r.turf_name} on ${r.date}`} checked={selected.has(r.id)} onChange={() => toggleSelected(r.id)} />}</td>
                  <td data-label="Turf">{r.turf_name}</td><td data-label="Date">{r.date}</td><td data-label="Time">{span(r.start_min, r.slot_minutes)}</td>
                  <td data-label="Status"><span className={'tag ' + r.status}>{r.status}</span></td>
                  <td data-label="Payment">{payText(r)} <span className={'tag ' + r.payment_status}>{r.payment_status}</span></td>
                  <td data-label="Action">
                    {r.status === 'confirmed' && !r.is_old && <button type="button" onClick={() => shareMatch(r)}>Share details</button>}{' '}
                    {r.status === 'pending' && (
                      <button
                        disabled={!r.can_cancel}
                        title={r.can_cancel ? 'Cancel this booking' : 'Cancellation closes 3 hours before kick-off'}
                        onClick={() => cancel(r.id)}
                      >Cancel</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!!rows.length && (
        <p className="bookNote">Pending bookings can be cancelled up to 3 hours before kick-off. Confirmed bookings can't be cancelled online.</p>
      )}
      <ComplaintBox />
    </>
  );
}

function ComplaintBox({ user, onRequireLogin }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!user && onRequireLogin) {
      onRequireLogin(null, 'Log in to send your complaint.');
      return;
    }
    setErr('');
    setSent(null);
    setBusy(true);
    try {
      setSent(await api('/complaints', { method: 'POST', body: { message: message.trim() } }));
      setMessage('');
    } catch (x) {
      setErr(x.message);
    }
    setBusy(false);
  };

  return (
    <section id="complaint" className="complaintSec" aria-labelledby="complaintTitle">
      <div className="complaintHead">
        <span className="complaintKicker">Talk to us</span>
        <h2 id="complaintTitle">Complaint box</h2>
        <p>Something not right? Send it straight to the turf team. Every message is saved with a serial number, date and time so nothing gets lost.</p>
        <ul className="complaintPoints">
          <li>Booking or payment problem</li>
          <li>Facility, hygiene or safety issue</li>
          <li>Anything else we should fix</li>
        </ul>
      </div>

      <form className="complaintForm" onSubmit={submit}>
        <label htmlFor="complaintMessage">Your message</label>
        <textarea
          id="complaintMessage"
          value={message}
          onChange={(e) => { setMessage(e.target.value); if (sent) setSent(null); if (err) setErr(''); }}
          placeholder="Tell us exactly what happened…"
          minLength={5}
          maxLength={1000}
          rows={6}
          required
        />
        <div className="complaintMeta">
          <span>{message.length} / 1000</span>
          <button className="primary" disabled={busy || message.trim().length < 5}>
            {busy ? 'Sending…' : 'Send complaint'}
          </button>
        </div>
        {err && <p className="complaintErr" role="alert">{err}</p>}
        {sent && (
          <p className="complaintOk" role="status">
            Received. Complaint <b>#{String(sent.serial).padStart(3, '0')}</b> · {sent.created_date} at {sent.created_time}.
            {' '}The team will review it.
          </p>
        )}
      </form>
    </section>
  );
}

function ComplaintAdmin() {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('all');
  const load = () => api('/complaints?status=' + filter).then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); }, [filter]);
  const markRead = async (id) => {
    try { await api(`/complaints/${id}/read`, { method: 'PATCH' }); load(); }
    catch (e) { alert(e.message); }
  };

  return (
    <>
      <h2 style={{ marginTop: 32 }}>Complaints</h2>
      <p>Every complaint is listed in serial order, with the date and time it arrived.</p>
      <div className="row" style={{ margin: '12px 0' }}>
        {[['all', 'All'], ['unread', 'Unread'], ['read', 'Read']].map(([k, label]) => (
          <button key={k} className={filter === k ? 'primary' : ''} onClick={() => setFilter(k)}>{label}</button>
        ))}
      </div>
      {!rows.length && <p>No complaints here.</p>}
      {!!rows.length && (
        <div className="complaintTableWrap">
          <table>
            <thead><tr><th>Serial</th><th>Date</th><th>Time</th><th>From</th><th>Message</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.is_read ? '' : 'complaintNew'}>
                  <td data-label="Serial"><b>#{String(r.serial).padStart(3, '0')}</b></td>
                  <td data-label="Date">{r.created_date}</td>
                  <td data-label="Time">{r.created_time}</td>
                  <td data-label="From">
                    <span className="complaintFrom">{r.name}<small>{r.role} · {r.email}</small></span>
                  </td>
                  <td data-label="Message" className="complaintCell">{r.message}</td>
                  <td data-label="Status"><span className={'tag ' + (r.is_read ? 'read' : 'pending')}>{r.is_read ? 'read' : 'new'}</span></td>
                  <td data-label="Action">{!r.is_read && <button onClick={() => markRead(r.id)}>Mark read</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function UserLookup() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [allRows, setAllRows] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [allBusy, setAllBusy] = useState(false);
  const [allErr, setAllErr] = useState('');
  const find = async (e) => {
    e.preventDefault();
    const name = q.trim();
    if (name.length < 2) { setErr('Type at least 2 characters of the username.'); return; }
    setErr(''); setBusy(true); setRows(null);
    try {
      const r = await api('/users/lookup?username=' + encodeURIComponent(name));
      setRows(r.users);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const toggleAll = async () => {
    if (showAll) { setShowAll(false); return; }
    setShowAll(true); setAllErr(''); setAllBusy(true);
    try {
      const r = await api('/users');
      setAllRows(r.users);
    } catch (x) { setAllErr(x.message); }
    setAllBusy(false);
  };
  return (
    <>
      <h2 style={{ marginTop: 32 }}>Find user details</h2>
      <p>Paste a user&apos;s display name (username) to see their name, phone number and email — or open the full user list.</p>
      <form className="card lookupForm" onSubmit={find}>
        <label htmlFor="userLookupName">Username / display name</label>
        <div className="row">
          <input id="userLookupName" placeholder="e.g. Nahid Islam" value={q} autoComplete="off"
            onChange={(e) => { setQ(e.target.value); if (err) setErr(''); }} />
          <button className="primary" disabled={busy}>{busy ? 'Searching…' : 'Find user'}</button>
        </div>
        {err && <p className="err">{err}</p>}
      </form>
      {rows && (
        <div className="lookupResults" aria-live="polite">
          {!rows.length && <p className="card">No user found for “{q.trim()}”.</p>}
          {!!rows.length && (
            <>
              <p><b>{rows.length}</b> {rows.length === 1 ? 'match' : 'matches'} found.</p>
              <div className="lookupCards">
                {rows.map((u) => (
                  <div className="card lookupCard" key={u.id}>
                    <h3>{u.name}</h3>
                    <dl>
                      <div><dt>Username</dt><dd>{u.username}</dd></div>
                      <div><dt>Phone</dt><dd>{u.phone || '—'}</dd></div>
                      <div><dt>Email</dt><dd>{u.email}</dd></div>
                      <div><dt>Role</dt><dd><span className={'tag ' + u.role}>{u.role}</span></dd></div>
                      <div><dt>Joined</dt><dd>{u.joined ? String(u.joined).replace('T', ' ').slice(0, 16) + ' UTC' : '—'}</dd></div>
                      <div><dt>User ID</dt><dd>#{u.id}</dd></div>
                    </dl>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      <div className="row" style={{ margin: '18px 0 8px' }}>
        <button onClick={toggleAll}>{showAll ? 'Hide all users' : 'Show all users'}</button>
      </div>
      {showAll && (
        <div className="userDirectory" aria-live="polite">
          <p><b>{allBusy && !allRows ? '…' : allRows?.length ?? 0}</b> registered {allRows?.length === 1 ? 'user' : 'users'} — everyone who ever signed up.</p>
          {allErr && <p className="err">{allErr}</p>}
          {allBusy && !allRows && <p>Loading users…</p>}
          {!!allRows?.length && (
            <div className="userTableWrap">
              <table>
                <thead><tr><th>ID</th><th>Username / Name</th><th>Phone</th><th>Email</th><th>Role</th><th>Joined (UTC)</th></tr></thead>
                <tbody>
                  {allRows.map((u) => (
                    <tr key={u.id}>
                      <td data-label="ID">#{u.id}</td>
                      <td data-label="Username / Name"><b>{u.name}</b></td>
                      <td data-label="Phone">{u.phone || '—'}</td>
                      <td data-label="Email">{u.email}</td>
                      <td data-label="Role"><span className={'tag ' + u.role}>{u.role}</span></td>
                      <td data-label="Joined (UTC)">{u.joined ? String(u.joined).replace('T', ' ').slice(0, 16) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function Manager() {
  const [rows, setRows] = useState([]);
  const [show, setShow] = useState('submitted');
  const load = () => api('/manager/payments?status=' + show).then(setRows);
  useEffect(() => { load(); }, [show]);
  const act = async (r, action) => {
    try { await api('/manager/payments', { method: 'PATCH', body: { payment_method: r.payment_method, trx_id: r.trx_id, action } }); } catch (e) { alert(e.message); }
    load();
  };
  return (
    <>
      <PageBanner img="/media/pitch-top.svg" title="Payment verification" sub="Match each TrxID, then approve" />
      <EarningsStats />
      <ManagerSchedule onPaymentAction={act} />
      <p>bKash payments are automatically verified by the server. Review Nagad TrxIDs here and approve or reject them. One payment can cover several slots.</p>
      <div className="row" style={{ margin: '12px 0' }}>
        {[['submitted', 'Waiting'], ['paid', 'Approved'], ['rejected', 'Rejected']].map(([k, label]) => (
          <button key={k} className={show === k ? 'primary' : ''} onClick={() => setShow(k)}>{label}</button>
        ))}
      </div>
      {!rows.length && <p>Nothing here.</p>}
      {!!rows.length && (
        <div className="tableWrap" role="region" aria-label="Payments awaiting verification" tabIndex={0}>
          <table>
            <thead><tr><th>Method</th><th>TrxID</th><th>Total</th><th>Client</th><th>Slots</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.payment_method + r.trx_id}>
                  <td data-label="Method">{r.payment_method.toUpperCase()}</td>
                  <td data-label="TrxID"><b>{r.trx_id}</b></td>
                  <td data-label="Total">৳{r.amount}{r.coupon && <small> ({r.coupon})</small>}</td>
                  <td data-label="Client">{r.client_name}</td>
                  <td data-label="Slots">{r.slots.map((x, i) => <div key={i}>{x.turf_name} · {x.date} {span(x.start_min, x.slot_minutes)}</div>)}</td>
                  <td data-label="Action">
                    {show === 'submitted' && (
                      <>
                        <button className="primary" onClick={() => act(r, 'approve')}>Approve</button>{' '}
                        <button onClick={() => act(r, 'reject')}>Reject</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function ReviewAdmin() {
  const [reviews, setReviews] = useState([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [ratingFilter, setRatingFilter] = useState('all');
  const [search, setSearch] = useState('');
  const load = () => api('/manager/reviews').then(setReviews).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const query = search.trim().toLocaleLowerCase();
  const filteredReviews = reviews.filter((review) =>
    (ratingFilter === 'all' || review.rating === Number(ratingFilter))
    && (!query || [review.player_name, review.player_email, review.turf_name, review.match_date, review.comment]
      .some((value) => String(value || '').toLocaleLowerCase().includes(query)))
  );
  const remove = async (review) => {
    if (!window.confirm(`Delete ${review.player_name}'s review for ${review.turf_name}? Attached photos will also be deleted.`)) return;
    setBusyId(review.id); setError('');
    try { await api(`/manager/reviews/${review.id}`, { method: 'DELETE' }); setReviews((rows) => rows.filter((row) => row.id !== review.id)); }
    catch (e) { setError(e.message); }
    finally { setBusyId(null); }
  };
  return (
    <section className="reviewAdmin" aria-labelledby="reviewAdminTitle">
      <div className="reviewAdminHead"><div><h2 id="reviewAdminTitle">Player reviews</h2><p>Manage reviews from every player. Removing a review also removes its attached photos.</p></div><span className="bookingSelectedCount">{reviews.length} review{reviews.length === 1 ? '' : 's'}</span></div>
      {error && <p className="err" role="alert">{error}</p>}
      {!!reviews.length && <div className="reviewAdminControls">
        <label>Rating <select value={ratingFilter} onChange={(event) => setRatingFilter(event.target.value)}>
          <option value="all">All ratings</option>{[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating} star{rating === 1 ? '' : 's'}</option>)}
        </select></label>
        <label className="reviewAdminSearch">Search player, date, turf, or comment <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email, YYYY-MM-DD…" /></label>
        <span className="reviewAdminResultCount">Showing {filteredReviews.length} of {reviews.length}</span>
      </div>}
      {!reviews.length && !error ? <p className="managerScheduleEmpty">No player reviews yet.</p> : (
        filteredReviews.length ? <div className="reviewAdminList">{filteredReviews.map((review) => <article className="reviewAdminCard" key={review.id}>
          <div className="reviewAdminDetails">
            <div className="reviewStars" aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}<span>{'★'.repeat(5 - review.rating)}</span></div>
            <p>{review.comment}</p>
            <small><b>{review.player_name}</b> · {review.player_email} · {review.turf_name} · Match {review.match_date}</small>
            {!!review.photos?.length && <div className="reviewCardPhotos">{review.photos.map((photo) => <a href={apiBase() + photo.url} target="_blank" rel="noreferrer" key={photo.id}><img src={apiBase() + photo.url} alt={`Photo attached to ${review.player_name}'s review`} loading="lazy" /></a>)}</div>}
          </div>
          <button type="button" className="reviewAdminDelete" disabled={busyId === review.id} onClick={() => remove(review)}>{busyId === review.id ? 'Deleting…' : 'Delete review'}</button>
        </article>)}</div> : <p className="managerScheduleEmpty">No reviews match these filters.</p>
      )}
    </section>
  );
}

function ManagerSchedule({ onPaymentAction }) {
  const [date, setDate] = useState(dhakaDate());
  const [bookings, setBookings] = useState([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const load = () => api(`/manager/schedule?date=${encodeURIComponent(date)}`)
    .then((result) => { setBookings(result.bookings || []); setError(''); })
    .catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const refresh = window.setInterval(load, 30000);
    return () => window.clearInterval(refresh);
  }, [date]);
  const cancel = async (booking) => {
    if (!window.confirm(`Cancel ${booking.client_name}'s ${booking.turf_name} slot at ${span(booking.start_min, booking.slot_minutes)}? This will not automatically issue a refund.`)) return;
    setBusyId(booking.id); setError('');
    try { await api(`/manager/bookings/${booking.id}`, { method: 'PATCH', body: { action: 'cancel' } }); await load(); }
    catch (e) { setError(e.message); }
    finally { setBusyId(null); }
  };
  const submitted = bookings.filter((booking) => booking.payment_status === 'submitted').length;
  return (
    <section className="managerSchedule" aria-labelledby="managerScheduleTitle">
      <div className="managerScheduleHead">
        <div><h2 id="managerScheduleTitle">Daily match schedule</h2><p>{bookings.length} active slot{bookings.length === 1 ? '' : 's'} · {submitted} payment{submitted === 1 ? '' : 's'} need review</p></div>
        <label htmlFor="managerScheduleDate">Match date <input id="managerScheduleDate" type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {!bookings.length && !error ? <p className="managerScheduleEmpty">No active matches on this date.</p> : !!bookings.length && (
        <div className="tableWrap managerScheduleTable" role="region" aria-label="Daily match schedule" tabIndex={0}>
          <table><thead><tr><th>Time</th><th>Player</th><th>Turf / format</th><th>Amount</th><th>Payment</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>{bookings.map((booking) => <tr key={booking.id}>
              <td data-label="Time"><b>{span(booking.start_min, booking.slot_minutes)}</b></td>
              <td data-label="Player">{booking.client_name}{booking.client_phone && <small className="schedulePhone">{booking.client_phone}</small>}</td>
              <td data-label="Turf / format">{booking.turf_name}<small className="schedulePhone">{booking.format || '—'}</small></td>
              <td data-label="Amount">৳{booking.amount}</td>
              <td data-label="Payment"><span className={'tag ' + (booking.payment_status || 'unpaid')}>{booking.payment_method ? booking.payment_method.toUpperCase() : '—'} · {booking.payment_status || 'unpaid'}</span>{booking.trx_id && <small className="schedulePhone">TrxID: {booking.trx_id}</small>}</td>
              <td data-label="Status"><span className={'tag ' + booking.status}>{booking.status}</span></td>
              <td data-label="Actions" className="managerScheduleActions">
                {booking.payment_status === 'submitted' && booking.payment_method && booking.trx_id && <>
                  <button type="button" className="primary" disabled={busyId === booking.id} onClick={async () => { await onPaymentAction(booking, 'approve'); await load(); }}>Approve</button>{' '}
                  <button type="button" disabled={busyId === booking.id} onClick={async () => { await onPaymentAction(booking, 'reject'); await load(); }}>Reject</button>{' '}
                </>}
                {['pending', 'confirmed'].includes(booking.status) && booking.payment_status !== 'processing' && <button type="button" className="scheduleCancel" disabled={busyId === booking.id} onClick={() => cancel(booking)}>{busyId === booking.id ? 'Working…' : 'Cancel slot'}</button>}
              </td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function EarningsStats() {
  const [period, setPeriod] = useState('daily');
  const [date, setDate] = useState(() => dhakaDate());
  const [week, setWeek] = useState(() => isoWeek());
  const [month, setMonth] = useState(() => dhakaDate().slice(0, 7));
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [excelBusy, setExcelBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const value = period === 'daily' ? date : period === 'weekly' ? week : month;
  const param = period === 'daily' ? 'date' : period === 'weekly' ? 'week' : 'month';
  const query = `period=${period}&${param}=${encodeURIComponent(value)}`;

  const load = async () => {
    setLoading(true);
    setError('');
    try { setReport(await api(`/manager/revenue-summary?${query}`)); }
    catch (err) { setReport(null); setError(err.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [query]);
  useEffect(() => {
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, [query]);

  const taka = (amount) => `৳${Number(amount || 0).toLocaleString('en-BD', { maximumFractionDigits: 2 })}`;
  const exportExcel = async () => {
    setExcelBusy(true);
    setError('');
    try {
      const native = isNative();
      const token = native ? await getToken() : '';
      const response = await fetch(`${apiBase()}/api/manager/revenue-summary.xls?${query}`, {
        credentials: native ? 'omit' : 'include',
        headers: {
          ...(native && { 'X-Native-App': 'true' }),
          ...(token && { Authorization: `Bearer ${token}` }),
        },
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'Could not export the Excel report');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `turf-earnings-${period}-${value}.xls`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { setError(err.message); }
    finally { setExcelBusy(false); }
  };
  const exportPdf = () => {
    if (!report) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) { setError('Allow pop-ups to print or save the PDF report.'); return; }
    const esc = (input) => String(input ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const rows = [
      ['Confirmed bookings', report.confirmed_bookings, taka(report.total_revenue)],
      ['5v5', report.formats['5v5'].count, taka(report.formats['5v5'].revenue)],
      ['7v7', report.formats['7v7'].count, taka(report.formats['7v7'].revenue)],
      ['Nagad', report.payment_methods.nagad.count, taka(report.payment_methods.nagad.revenue)],
      ['bKash', report.payment_methods.bkash.count, taka(report.payment_methods.bkash.revenue)],
      ['Cancelled slots', report.cancelled_slots, '—'],
    ];
    printWindow.document.open();
    printWindow.onload = () => printWindow.print();
    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Earings Stats ${esc(report.value)}</title><style>body{font:14px Arial,sans-serif;color:#112d32;padding:32px}h1{margin-bottom:4px}p{color:#4f4a41}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{padding:12px;border:1px solid #8697c4;text-align:left}th{background:#ede8f5}@media print{body{padding:0}}</style></head><body><h1>Earings Stats</h1><p>${esc(report.period)} · ${esc(report.value)} · ${esc(report.timezone)}</p><p>Confirmed bookings: <b>${esc(report.confirmed_bookings)}</b> · Total revenue: <b>${esc(taka(report.total_revenue))}</b></p><table><thead><tr><th>Breakdown</th><th>Count</th><th>Revenue</th></tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`);
    printWindow.document.close();
  };

  return <>
    <button type="button" className="primary earningsStatsToggle" aria-expanded={expanded} aria-controls="manager-earnings-stats" onClick={() => setExpanded((open) => !open)}>
      {expanded ? 'Hide Earings Stats' : 'Earings Stats'}
    </button>
    {expanded && <section id="manager-earnings-stats" className="revenuePanel" aria-labelledby="manager-earnings-title">
      <div className="revenueHeader">
        <div><h3 id="manager-earnings-title">Earings Stats</h3><p>All turfs · Server-calculated totals · Asia/Dhaka</p></div>
        <div className="revenueControls">
          <div className="revenuePeriodSwitch" role="group" aria-label="Earnings period">
            <button type="button" aria-pressed={period === 'daily'} onClick={() => setPeriod('daily')}>Today</button>
            <button type="button" aria-pressed={period === 'weekly'} onClick={() => setPeriod('weekly')}>Week</button>
            <button type="button" aria-pressed={period === 'monthly'} onClick={() => setPeriod('monthly')}>Month</button>
          </div>
          {period === 'daily' ? <label className="revenueDateControl">Day<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
            : period === 'weekly' ? <label className="revenueDateControl">Week<input type="week" value={week} onChange={(event) => setWeek(event.target.value)} /></label>
              : <label className="revenueDateControl">Month<input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>}
          <button type="button" className="primary revenueExport" onClick={exportExcel} disabled={excelBusy || loading || !report}>{excelBusy ? 'Preparing…' : 'Export Excel'}</button>
          <button type="button" className="revenueExport" onClick={exportPdf} disabled={loading || !report}>Export PDF</button>
        </div>
      </div>
      {error && <p className="revenueError" role="alert">{error}</p>}
      {report && <>
        <div className="revenueTotals" aria-live="polite">
          <div><span>Confirmed bookings</span><b>{report.confirmed_bookings}</b></div>
          <div><span>Total revenue</span><b>{taka(report.total_revenue)}</b></div>
        </div>
        <div className="tableWrap revenueTableWrap"><table className="revenueTable">
          <thead><tr><th>Breakdown</th><th>Count</th><th>Revenue</th></tr></thead>
          <tbody>
            <tr><td data-label="Breakdown">5v5</td><td data-label="Count">{report.formats['5v5'].count}</td><td data-label="Revenue">{taka(report.formats['5v5'].revenue)}</td></tr>
            <tr><td data-label="Breakdown">7v7</td><td data-label="Count">{report.formats['7v7'].count}</td><td data-label="Revenue">{taka(report.formats['7v7'].revenue)}</td></tr>
            <tr><td data-label="Breakdown">Nagad</td><td data-label="Count">{report.payment_methods.nagad.count}</td><td data-label="Revenue">{taka(report.payment_methods.nagad.revenue)}</td></tr>
            <tr><td data-label="Breakdown">bKash</td><td data-label="Count">{report.payment_methods.bkash.count}</td><td data-label="Revenue">{taka(report.payment_methods.bkash.revenue)}</td></tr>
            <tr><td data-label="Breakdown">Cancelled slots</td><td data-label="Count">{report.cancelled_slots}</td><td data-label="Revenue">—</td></tr>
          </tbody>
        </table></div>
      </>}
    </section>}
  </>;
}

function Owner({ user }) {
  const [turfs, setTurfs] = useState([]);
  const [rows, setRows] = useState([]);
  const [sum, setSum] = useState({});
  const [notifications, setNotifications] = useState([]);
  const [notice, setNotice] = useState(null);
  const load = () => {
    api('/turfs').then((t) => setTurfs(t.filter((x) => x.owner_id === user.id)));
    api('/owner/bookings').then(setRows);
    api('/owner/summary').then(setSum);
    api('/owner/notifications').then(setNotifications);
  };
  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    let stream;
    let closed = false;
    const onConfirmed = (event) => {
      const booking = JSON.parse(event.data);
      setNotice(booking);
      load();
    };
    const onBookingChanged = () => load();
    if (typeof EventSource !== 'undefined') {
      api('/owner/events-ticket').then(({ ticket }) => {
        if (closed) return;
        stream = new EventSource(`${apiBase()}/api/owner/events?ticket=${encodeURIComponent(ticket)}`);
        stream.addEventListener('booking-confirmed', onConfirmed);
        stream.addEventListener('booking-cancelled', onBookingChanged);
      }).catch(() => {});
    }
    return () => { closed = true; clearInterval(timer); stream?.close(); };
  }, []);

  const cancel = async (id) => { await api(`/owner/bookings/${id}`, { method: 'PATCH', body: { status: 'cancelled' } }); load(); };
  const unread = notifications.filter((n) => !n.is_read).length;
  const clearNotifications = async () => { await api('/owner/notifications/read', { method: 'PATCH' }); load(); };
  const taka = (amount) => `৳${Number(amount || 0).toLocaleString('en-BD', { maximumFractionDigits: 2 })}`;

  return (
    <>
      <PageBanner img="/media/stadium-night.svg" title="Owner dashboard" sub=" Yourturf, bookings and earnings" />
      <div className="ownerNoticeBar">
        <div><b>Notifications</b><span className="ownerNoticeBadge" aria-label={`${unread} unread notifications`}>{unread}</span></div>
        {!!unread && <button type="button" onClick={clearNotifications}>Mark all read</button>}
        {!!unread && <p>{notifications.filter((n) => !n.is_read).slice(0, 3).map((n) => n.message).join(' · ')}</p>}
      </div>
      {notice && <div className="ownerToast" role="status">
        <span><b>Booking confirmed</b> · {notice.client_name} · {notice.format} · {span(notice.start_min, notice.slot_minutes)} · ৳{notice.amount}</span>
        <button type="button" aria-label="Dismiss notification" onClick={() => setNotice(null)}>×</button>
      </div>}
      <div className="stats">
        <div className="card"><b>{sum.confirmed_bookings ?? 0}</b><p>Confirmed bookings</p></div>
        <div className="card"><b>৳{sum.earnings ?? 0}</b><p>Verified earnings</p></div>
        <div className="card"><b>{turfs[0]?.name || MAIN_TURF}</b><p>Main turf</p></div>
      </div>

      <p className="banner"><b>{MAIN_TURF}</b> is the fixed venue for this site. New turfs cannot be added.</p>

      <h3>Booking months</h3>
      {turfs.map((t) => <MonthModes key={t.id} t={t} />)}

      <h3>Bookings</h3>
      <p>Bookings appear here as soon as the manager confirms payment.</p>
      {!rows.length && <p>No bookings yet.</p>}
      {!!rows.length && (
        <div className="tableWrap" role="region" aria-label="Owner bookings" tabIndex={0}>
          <table>
            <thead><tr><th>Turf</th><th>Customer</th><th>Date</th><th>Format</th><th>Time slot</th><th>Amount</th><th>Status</th><th>Payment</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="Turf">{r.turf_name}</td>
                  <td data-label="Customer">{r.client_name}</td>
                  <td data-label="Date">{r.date}</td>
                  <td data-label="Format">{r.format || '—'}</td>
                  <td data-label="Time slot">{span(r.start_min, r.slot_minutes)}</td>
                  <td data-label="Amount">৳{r.amount}</td>
                  <td data-label="Status"><span className={'tag ' + r.status}>{r.status}</span></td>
                  <td data-label="Payment">{payText(r)} <span className={'tag ' + r.payment_status}>{r.payment_status}</span></td>
                  <td data-label="Action">{['pending', 'confirmed'].includes(r.status) && <button onClick={() => cancel(r.id)}>Cancel</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function MonthModes({ t }) {
  const [modes, setModes] = useState({});
  useEffect(() => { api(`/turfs/${t.id}/months`).then((r) => setModes(Object.fromEntries(r.map((x) => [x.month, x.mode])))); }, []);
  const set = async (month, mode) => {
    await api(`/owner/turfs/${t.id}/months`, { method: 'PUT', body: { month, mode } });
    setModes({ ...modes, [month]: mode });
  };
  return (
    <div className="card" style={{ marginBottom: 10 }}>
      <b>{t.name}</b>
      <div className="row" style={{ flexWrap: 'wrap', marginTop: 8 }}>
        {monthKeys(4).map((k) => (
          <label key={k}>{monthName(k)}
            <select value={modes[k] || 'open'} onChange={(e) => set(k, e.target.value)}>
              <option value="open">Online booking</option>
              <option value="preview">Trial preview</option>
              <option value="closed">Closed</option>
            </select>
          </label>
        ))}
      </div>
    </div>
  );
}

function CouponAdmin() {
  const blank = { code: '', type: 'percent', value: '', min_total: '', max_uses: '', expires: '' };
  const [rows, setRows] = useState([]);
  const [f, setF] = useState(blank);
  const [err, setErr] = useState('');
  const load = () => api('/manager/coupons').then(setRows);
  useEffect(() => { load(); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const add = async (e) => {
    e.preventDefault();
    setErr('');
    try { await api('/manager/coupons', { method: 'POST', body: f }); setF(blank); load(); } catch (x) { setErr(x.message); }
  };
  const toggle = async (c) => { await api(`/manager/coupons/${c.id}`, { method: 'PATCH', body: { active: c.active ? 0 : 1 } }); load(); };
  const remove = async (c) => {
    if (!window.confirm(`Delete coupon ${c.code}? Existing bookings will keep their recorded discount.`)) return;
    setErr('');
    try {
      await api(`/manager/coupons/${c.id}`, { method: 'DELETE' });
      await load();
    } catch (x) { setErr(x.message); }
  };
  return (
    <>
      <h2 style={{ marginTop: 32 }}>Discount coupons</h2>
      <form className="card" onSubmit={add}>
        <div className="row">
          <input placeholder="Code (e.g. WELCOME10)" value={f.code} onChange={set('code')} />
          <select value={f.type} onChange={set('type')}>
            <option value="percent">Percent off (%)</option>
            <option value="fixed">Fixed amount off (৳)</option>
          </select>
          <input type="number" placeholder="Value" value={f.value} onChange={set('value')} />
        </div>
        <div className="row">
          <input type="number" placeholder="Minimum total ৳ (optional)" value={f.min_total} onChange={set('min_total')} />
          <input type="number" placeholder="Max uses (optional)" value={f.max_uses} onChange={set('max_uses')} />
          <input type="date" value={f.expires} onChange={set('expires')} title="Expiry date (optional)" />
        </div>
        {err && <p className="err">{err}</p>}
        <button className="primary">Create coupon</button>
        <p><small>Each customer can use a coupon once. A coupon never takes off more than 90%.</small></p>
      </form>
      {!!rows.length && (
        <div className="tableWrap" role="region" aria-label="Discount coupons" tabIndex={0}>
          <table style={{ marginTop: 12 }}>
            <thead><tr><th>Code</th><th>Discount</th><th>Min</th><th>Used</th><th>Expires</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td data-label="Code"><b>{c.code}</b></td>
                  <td data-label="Discount">{c.type === 'percent' ? `${c.value}%` : `৳${c.value}`}</td>
                  <td data-label="Min">{c.min_total ? `৳${c.min_total}` : '—'}</td>
                  <td data-label="Used">{c.used}{c.max_uses ? ` / ${c.max_uses}` : ''}</td>
                  <td data-label="Expires">{c.expires || '—'}</td>
                  <td data-label="Actions"><div className="row"><button onClick={() => toggle(c)}>{c.active ? 'Deactivate' : 'Activate'}</button><button type="button" className="danger" onClick={() => remove(c)}>Delete</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---------- looks: b-roll, hero, banners ----------
// Animated football backdrop shown behind the intro/login video while it loads.
function Broll() {
  return (
    <div className="broll" aria-hidden="true">
      <div className="lines" />
      <div className="ballRun"><img className="ballBounce" src="/media/ball.svg" alt="" /></div>
    </div>
  );
}

function PageBanner({ img, title, sub }) {
  return (
    <div className="pageBanner" style={{ backgroundImage: `url(${img})` }}>
      <div><h2>{title}</h2><p>{sub}</p></div>
    </div>
  );
}

// ---------- 3D football for the login page (three.js, loaded only on this page) ----------
// Draws a real football pattern: 12 black pentagons (icosahedron corners) among 20 hexagons.
function ballTexture(THREE) {
  const W = 1024, H = 512, phi = (1 + Math.sqrt(5)) / 2;
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const pent = [], hexa = [];
  for (const a of [-1, 1]) for (const b of [-phi, phi]) pent.push(norm([0, a, b]), norm([a, b, 0]), norm([b, 0, a]));
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    for (const cc of [-1, 1]) hexa.push(norm([a, b, cc]));
    hexa.push(norm([a / phi, 0, b * phi]), norm([0, a * phi, b / phi]), norm([a * phi, b / phi, 0]));
  }
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const lat = (0.5 - (y + 0.5) / H) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W) * Math.PI * 2;
      const dx = cl * Math.cos(lon), dy = sl, dz = cl * Math.sin(lon);
      let pv = -2; for (const v of pent) { const d = dx * v[0] + dy * v[1] + dz * v[2]; if (d > pv) pv = d; }
      let h1 = -2, h2 = -2; for (const h of hexa) { const d = dx * h[0] + dy * h[1] + dz * h[2]; if (d > h1) { h2 = h1; h1 = d; } else if (d > h2) h2 = d; }
      let shade = 245;
      if (pv - 0.0244 > h1) shade = 22;
      else if (h1 - h2 < 0.014 || Math.abs(pv - 0.0244 - h1) < 0.014) shade = 70;
      const o = (y * W + x) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = shade; img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

// busy = login request in progress (ball spins fast). kick = login worked: the ball is kicked at the screen, then onDone runs.
function Ball3D({ busy, kick, onDone }) {
  const box = useRef(null);
  const live = useRef({});
  live.current = { busy, kick, onDone };
  const done = useRef(false);
  const [fail, setFail] = useState(false);
  const finish = () => { if (!done.current) { done.current = true; live.current.onDone(); } };

  useEffect(() => {
    let dead = false, stop = () => {};
    import('three').then((THREE) => {
      if (dead) return;
      const el = box.current;
      let renderer;
      try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { setFail(true); return; }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.domElement.className = 'ball3dCanvas';
      el.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
      cam.position.set(0, 1.3, 6.5); cam.lookAt(0, 1.1, 0);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x1b4d2b, 1.4));
      const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(3, 6, 5); scene.add(sun);
      const tex = ballTexture(THREE);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.05 }));
      scene.add(ball);
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.95, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
      shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.01; scene.add(shadow);
      const size = () => {
        const w = el.clientWidth || 300, h = el.clientHeight || 190;
        renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
      };
      size();
      const ro = new ResizeObserver(size); ro.observe(el);
      const clock = new THREE.Clock();
      let t = 0, kt = -1, raf = 0;
      const loop = () => {
        raf = requestAnimationFrame(loop);
        const dt = Math.min(clock.getDelta(), 0.05);
        const { busy: b, kick: k } = live.current;
        t += dt * (b ? 1.8 : 1);
        ball.rotation.y += dt * (b ? 9 : 1.6);
        ball.rotation.x += dt * (b ? 5 : 0.5);
        if (!k) {
          const h = Math.abs(Math.sin(t * 2.6));
          ball.position.set(0, 1 + h, 0);
          shadow.scale.setScalar(1 - h * 0.35);
          shadow.material.opacity = 0.32 - h * 0.18;
        } else {
          if (kt < 0) kt = 0;
          kt += dt;
          const p = Math.min(kt / 1.0, 1);
          ball.position.set(0, 1.1 + p * 0.5, p * p * p * 5.6);
          ball.rotation.x += dt * 18;
          shadow.material.opacity = 0.3 * (1 - p);
          if (kt > 1.25) finish();
        }
        renderer.render(scene, cam);
      };
      loop();
      stop = () => {
        cancelAnimationFrame(raf); ro.disconnect(); tex.dispose();
        ball.geometry.dispose(); ball.material.dispose(); renderer.dispose(); renderer.domElement.remove();
      };
    }).catch(() => setFail(true));
    return () => { dead = true; stop(); };
  }, []);

  // Safety net: if 3D is unavailable, or reduced motion is on, never leave the person stuck on the login page.
  useEffect(() => {
    if (!kick) return undefined;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const id = setTimeout(finish, fail || reduce ? 0 : 2600);
    return () => clearTimeout(id);
  }, [kick, fail]);

  return (
    <div className="ball3dSlot">
      <div ref={box} className={'ball3d' + (kick ? ' kick' : '')} aria-hidden="true">
        {fail && <img className="ball3dFallback" src="/media/ball.svg" alt="" />}
        {kick && <div className="goalText">GOAL!</div>}
      </div>
    </div>
  );
}

// Full-window looping b-roll behind the intro and login screens.
function LoginVideo({ src = LOGIN_VIDEO, poster = LOGIN_POSTER }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="loginBg" aria-hidden="true">
      <Broll />
      {poster && <img className="loginPoster" src={poster} alt="" />}
      <video className={'loginVideo' + (ok ? ' on' : '')} src={src} autoPlay muted loop playsInline preload="auto" disablePictureInPicture onCanPlay={() => setOk(true)} />
    </div>
  );
}

const SpeakerOn = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M11 5 6.5 9H3v6h3.5L11 19V5Z" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" />
  </svg>
);
const SpeakerOff = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M11 5 6.5 9H3v6h3.5L11 19V5Z" />
    <path d="m16 9 5 6M21 9l-5 6" />
  </svg>
);

// Background music for the intro/login screens. Browsers block unmuted
// autoplay, so it starts off; the toggle is the user gesture that starts it.
function Bgm() {
  const audio = useRef(null);
  const [on, setOn] = useState(false);
  const [available, setAvailable] = useState(true);

  useEffect(() => {
    let saved = false;
    try { saved = localStorage.getItem(BGM_KEY) === '1'; } catch { /* private mode */ }
    if (!saved) return;
    const el = audio.current;
    if (!el) return;
    el.volume = BGM_VOLUME;
    el.play().then(() => setOn(true)).catch(() => setOn(false));
  }, []);

  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (on) {
      el.pause();
      setOn(false);
      try { localStorage.setItem(BGM_KEY, '0'); } catch { /* private mode */ }
      return;
    }
    el.volume = BGM_VOLUME;
    el.play().then(() => {
      setOn(true);
      try { localStorage.setItem(BGM_KEY, '1'); } catch { /* private mode */ }
    }).catch(() => setOn(false));
  };

  if (!available) return null;

  return (
    <>
      <audio ref={audio} src={LOGIN_BGM} loop preload="auto" onError={() => setAvailable(false)} />
      <button
        type="button"
        className="bgmToggle"
        aria-pressed={on}
        aria-label={on ? 'Turn background music off' : 'Turn background music on'}
        onClick={toggle}
      >
        {on ? <SpeakerOn /> : <SpeakerOff />}
        <span>{on ? 'Music on' : 'Music off'}</span>
      </button>
    </>
  );
}

function AuthCaption() {
  return (
    <div className="authCaption">
      <h1>⚽ Nahid Turf</h1>
      <p>Book your pitch. Play like legends.</p>
    </div>
  );
}
