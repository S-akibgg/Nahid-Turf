import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { TURF } from './siteInfo.js';
import './siteHeader.css';

const LINKS = [
  ['home', 'Home'],
  ['owners', 'About'],
  ['amenities', 'Amenities'],
  ['gallery', 'Gallery'],
  ['faq', 'FAQ'],
  ['contact', 'Contact'],
];

const prettyPhone = (phone) => (phone.length === 11 ? `${phone.slice(0, 5)}-${phone.slice(5)}` : phone);

const PinIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 10c0 5.5-8 12-8 12S4 15.5 4 10a8 8 0 1 1 16 0Z" />
    <circle cx="12" cy="10" r="2.6" />
  </svg>
);
const ClockIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 1.8" />
  </svg>
);
const PhoneIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6.5 3h3l1.5 4-2 1.5a15 15 0 0 0 6.5 6.5l1.5-2 4 1.5v3c0 1.7-1.3 3-3 3A16 16 0 0 1 3.5 6c0-1.7 1.3-3 3-3Z" />
  </svg>
);
const WhatsAppIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5Z" />
    <path d="M8.7 9.2c.2 2.8 2.3 4.9 5.1 5.1l1-1.3 1.7.8v1.4c0 .5-.4.9-.9.9-3.9-.3-7-3.4-7.3-7.3 0-.5.4-.9.9-.9h1.4l.8 1.7Z" />
  </svg>
);
const MailIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m3.5 7 8.5 6 8.5-6" />
  </svg>
);
const LoginIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
    <path d="M4 12h10M10 8l4 4-4 4" />
  </svg>
);
const TicketIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h16v3.5a1.5 1.5 0 0 0 0 3V17H4v-3.5a1.5 1.5 0 0 0 0-3V7Z" />
    <path d="M12 8.5v7" strokeDasharray="1.5 2.5" />
  </svg>
);
const FONT_COLORS = [
  { value: 'var(--color-teal-deep)', label: 'Deep teal' },
  { value: 'var(--color-teal-medium)', label: 'Medium teal' },
  { value: 'var(--color-earth-brown)', label: 'Earth brown' },
  { value: 'var(--color-taupe)', label: 'Warm taupe' },
];
const FONT_COLOR_KEY = 'turf_font_color';
function FontColorControl({ panelId = 'font-color-panel' }) {
  const [open, setOpen] = useState(false);
  const [color, setColor] = useState(() => {
    try {
      const saved = localStorage.getItem(FONT_COLOR_KEY);
      return FONT_COLORS.some((option) => option.value === saved) ? saved : FONT_COLORS[0].value;
    } catch { return FONT_COLORS[0].value; }
  });

  useEffect(() => {
    document.documentElement.style.setProperty('--font-primary', color);
    document.documentElement.style.setProperty('--ink', 'var(--font-primary)');
    try { localStorage.setItem(FONT_COLOR_KEY, color); } catch { /* storage may be unavailable */ }
  }, [color]);

  useEffect(() => {
    const syncColor = (event) => setColor(event.detail);
    window.addEventListener('turf:font-color', syncColor);
    return () => window.removeEventListener('turf:font-color', syncColor);
  }, []);

  const selectColor = (next) => {
    setColor(next);
    window.dispatchEvent(new CustomEvent('turf:font-color', { detail: next }));
  };

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [open]);

  return (
    <div className="fontColorControl">
      <button type="button" className="fontColorToggle" aria-label="Text color settings" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)}>
        <span aria-hidden="true">A</span><span className="fontColorToggleLabel">Text color</span>
      </button>
      {open && <div className="fontColorPanel" id={panelId} role="group" aria-label="Choose site text color">
        <strong>Text color</strong>
        <div className="fontColorSwatches">
          {FONT_COLORS.map((swatch) => <button
            key={swatch.value}
            type="button"
            className="fontColorSwatch"
            style={{ '--swatch-color': swatch.value }}
            aria-label={`Set text color to ${swatch.label}`}
            aria-pressed={color === swatch.value}
            onClick={() => selectColor(swatch.value)}
          />)}
        </div>
        <button type="button" className="fontColorReset" onClick={() => selectColor(FONT_COLORS[0].value)}>Reset</button>
      </div>}
    </div>
  );
}

const THEME_KEY = 'turf_theme_mode';
const THEME_OPTIONS = [
  { value: 'light', label: 'Light mode' },
  { value: 'system', label: 'System Default' },
  { value: 'dark', label: 'Dark Mode' },
];
try {
  const saved = localStorage.getItem(THEME_KEY);
  const initialMode = THEME_OPTIONS.some((option) => option.value === saved) ? saved : 'system';
  const effective = initialMode === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : initialMode;
  document.documentElement.dataset.theme = effective;
  document.documentElement.style.colorScheme = effective;
} catch { /* theme will be applied when the header mounts */ }
function ThemeControl({ panelId = 'theme-panel' }) {
  const [mode, setMode] = useState(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return THEME_OPTIONS.some((option) => option.value === saved) ? saved : 'system';
    } catch { return 'system'; }
  });
  const [open, setOpen] = useState(false);
  const [press, setPress] = useState(0);
  const animationTimer = useRef(null);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const effective = mode === 'system' ? (media.matches ? 'dark' : 'light') : mode;
      root.dataset.theme = effective;
      root.style.colorScheme = effective;
    };
    apply();
    try { localStorage.setItem(THEME_KEY, mode); } catch { /* storage may be unavailable */ }
    if (mode === 'system') media.addEventListener('change', apply);
    return () => {
      if (mode === 'system') media.removeEventListener('change', apply);
    };
  }, [mode]);

  useEffect(() => () => window.clearTimeout(animationTimer.current), []);

  useEffect(() => {
    const syncMode = (event) => setMode(event.detail);
    window.addEventListener('turf:theme-mode', syncMode);
    return () => window.removeEventListener('turf:theme-mode', syncMode);
  }, []);

  const select = (next) => {
    const root = document.documentElement;
    root.classList.add('theme-animating');
    void root.offsetWidth;
    window.clearTimeout(animationTimer.current);
    animationTimer.current = window.setTimeout(() => root.classList.remove('theme-animating'), 500);
    setPress((count) => count + 1);
    setMode(next);
    window.dispatchEvent(new CustomEvent('turf:theme-mode', { detail: next }));
  };

  return (
    <div className="themeControl">
      <button type="button" className="themeToggle" aria-label="Color theme settings" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)}>
        <span key={press} className="themeToggleIcon" aria-hidden="true">{mode === 'dark' ? '☾' : mode === 'light' ? '☀' : '◐'}</span>
        <span className="themeToggleLabel">Theme</span>
      </button>
      {open && <div className="themePanel" id={panelId} role="radiogroup" aria-label="Choose color theme">
        <strong>Color theme</strong>
        {THEME_OPTIONS.map((option) => <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={mode === option.value}
          className="themeOption"
          onClick={() => select(option.value)}
        >
          <span aria-hidden="true">{option.value === 'light' ? '☀' : option.value === 'dark' ? '☾' : '◐'}</span>
          {option.label}
          {mode === option.value && <span className="themeCheck" aria-hidden="true">✓</span>}
        </button>)}
      </div>}
    </div>
  );
}
const LogoutIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
    <path d="M15 8l4 4-4 4M19 12H9" />
  </svg>
);
const CalendarIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="3" />
    <path d="M8 3v4M16 3v4M3.5 10h17" />
  </svg>
);
const ArrowUpRight = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 17 17 7M9 7h8v8" />
  </svg>
);

// Small shield badge drawn inline so the header stays crisp at every size.
function BrandMark() {
  return (
    <svg className="brandMark" viewBox="0 0 56 64" aria-hidden="true">
      <path d="M28 2 52 10.2v19.6C52 43.8 42 55 28 62 14 55 4 43.8 4 29.8V10.2Z" fill="var(--color-teal-deep)" />
      <path d="M28 6.5 47.5 13.4v16.4C47.5 41 39.5 50.6 28 56.6 16.5 50.6 8.5 41 8.5 29.8V13.4Z" fill="var(--color-white)" />
      <path d="M28 10 44 15.7v14.1c0 9-6.3 16.7-16 22.2-9.7-5.5-16-13.2-16-22.2V15.7Z" fill="var(--color-surface)" stroke="var(--color-teal-deep)" strokeWidth="1.2" />
      <text x="28" y="26" textAnchor="middle" fontFamily="system-ui, sans-serif" fontSize="8.4" fontWeight="800" letterSpacing=".7" fill="var(--color-teal-deep)">NAHID</text>
      <text x="28" y="35" textAnchor="middle" fontFamily="system-ui, sans-serif" fontSize="7.2" fontWeight="800" letterSpacing="1.1" fill="var(--color-teal-deep)">TURF</text>
      <circle cx="28" cy="45" r="7.4" fill="var(--color-white)" stroke="var(--color-teal-deep)" strokeWidth="1.5" />
      <path d="M28 40.3 32 43.2l-1.5 4.6h-5L24 43.2Z" fill="var(--color-teal-deep)" />
      <path d="M23.7 37.4 24 43.2M32.3 37.4 32 43.2M20.7 45.7l3.8-2.5M35.3 45.7l-3.8-2.5M25.5 50l1-2.2h3l1 2.2" stroke="var(--color-teal-deep)" strokeWidth="1.2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

function NavActions({ user, onLogin, onLogout, onMine, onBook }) {
  if (!user) {
    return (
      <>
        <button type="button" className="pillBtn" onClick={onLogin}><LoginIcon /> Login</button>
        <button type="button" className="pillBtn bookPill" onClick={onBook}><CalendarIcon /> Book <ArrowUpRight /></button>
      </>
    );
  }

  if (user.role === 'client') {
    return (
      <>
        <button type="button" className="pillBtn" onClick={onMine}><TicketIcon /> My bookings</button>
        <button type="button" className="pillBtn" onClick={onLogout}><LogoutIcon /> Logout</button>
        <button type="button" className="pillBtn bookPill" onClick={onBook}><CalendarIcon /> Book <ArrowUpRight /></button>
      </>
    );
  }

  return (
    <>
      <span className="roleBadge">{user.role === 'manager' ? 'Manager' : 'Owner'}</span>
      <button type="button" className="pillBtn" onClick={onLogout}><LogoutIcon /> Logout</button>
    </>
  );
}

export default function SiteHeader({ user, view, active = 'home', onLogin, onLogout, onBook, onMine, onNavigate }) {
  const [phone, setPhone] = useState(TURF.phone);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuBtnRef = useRef(null);
  const drawerRef = useRef(null);
  const closeRef = useRef(null);

  // Prefer the live payment number, exactly like the footer does.
  useEffect(() => {
    api('/config')
      .then((cfg) => { if (/^01\d{9}$/.test(cfg.bkash || '')) setPhone(cfg.bkash); })
      .catch(() => {});
  }, []);

  useEffect(() => { setMenuOpen(false); }, [view]);

  // A drawer opened on a phone should not remain locked open after resizing to desktop.
  useEffect(() => {
    const closeOnDesktop = () => {
      if (window.innerWidth >= 1024) setMenuOpen(false);
    };
    window.addEventListener('resize', closeOnDesktop);
    return () => window.removeEventListener('resize', closeOnDesktop);
  }, []);

  // Drawer behaviour: lock the page, close on Escape, and keep focus inside.
  useEffect(() => {
    if (!menuOpen) return undefined;
    document.body.dataset.drawer = 'open';

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuBtnRef.current?.focus();
        return;
      }
      if (event.key !== 'Tab') return;
      const nodes = drawerRef.current?.querySelectorAll('a[href], button:not([disabled])');
      if (!nodes?.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 80);
    return () => {
      delete document.body.dataset.drawer;
      document.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [menuOpen]);

  const pretty = prettyPhone(phone);
  const wa = `https://wa.me/${phone.replace(/\D/g, '').replace(/^0/, '880')}`;
  const showLinks = !user || user.role === 'client';
  const go = (id) => {
    setMenuOpen(false);
    onNavigate?.(id);
  };
  const closeMenu = (restoreFocus = true) => {
    setMenuOpen(false);
    if (restoreFocus) menuBtnRef.current?.focus();
  };
  const closeThen = (fn) => () => {
    setMenuOpen(false);
    fn?.();
  };

  return (
    <header className="siteHead">
      <div className="topStrip">
        <div className="headerShell">
          <div className="stripGroup">
            <span className="stripItem stripAddress"><PinIcon /> {TURF.address}</span>
            <span className="stripDivider" aria-hidden="true" />
            <span className="stripItem stripHours"><ClockIcon /> Open · {TURF.shortHours}</span>
          </div>
          <div className="stripGroup stripRight">
            <a href={`tel:${phone}`} aria-label={`Call Nahid Turf at ${pretty}`}><PhoneIcon /> {pretty}</a>
            <a className="stripWa" href={wa} target="_blank" rel="noreferrer" aria-label="Message Nahid Turf on WhatsApp"><WhatsAppIcon /> WhatsApp</a>
            <a className="stripMail" href={`mailto:${TURF.email}`}><MailIcon /> {TURF.email}</a>
          </div>
        </div>
      </div>

      <div className="navBar">
        <div className="headerShell navShell">
          <a className="brand" href="#home" onClick={(e) => { e.preventDefault(); go('home'); }}>
            <BrandMark />
            <span className="brandName">Nahid <b>Turf</b></span>
          </a>

          {showLinks && (
            <nav className="mainNav" aria-label="Main navigation">
              {LINKS.map(([id, label]) => (
                <a
                  key={id}
                  href={`#${id}`}
                  className={active === id ? 'on' : ''}
                  aria-current={active === id ? 'page' : undefined}
                  onClick={(e) => { e.preventDefault(); go(id); }}
                >
                  {label}
                </a>
              ))}
            </nav>
          )}

          <div className="navActions">
            <NavActions user={user} onLogin={onLogin} onLogout={onLogout} onMine={onMine} onBook={onBook} />
          </div>
          <FontColorControl panelId="drawer-font-color-panel" />
          <ThemeControl panelId="drawer-theme-panel" />

          <button
            ref={menuBtnRef}
            type="button"
            className={'menuBtn' + (menuOpen ? ' open' : '')}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="site-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span /><span /><span />
          </button>
        </div>
      </div>

      <div
        className={'menuBackdrop' + (menuOpen ? ' open' : '')}
        onClick={() => closeMenu()}
        aria-hidden="true"
      />

      <aside
        id="site-menu"
        ref={drawerRef}
        className={'mobileDrawer' + (menuOpen ? ' open' : '')}
        role="dialog"
        aria-modal="true"
        aria-label="Site menu"
        aria-hidden={!menuOpen}
      >
        <div className="drawerHead">
          <a className="brand" href="#home" onClick={(e) => { e.preventDefault(); closeMenu(false); go('home'); }}>
            <BrandMark />
            <span className="brandName">Nahid <b>Turf</b></span>
          </a>
          <button
            ref={closeRef}
            type="button"
            className="drawerClose"
            onClick={() => closeMenu()}
            aria-label="Close menu"
          >
            ×
          </button>
        </div>

        {showLinks && (
          <>
            <span className="drawerSectionLabel">Explore</span>
            <nav className="drawerNav" aria-label="Mobile navigation">
              {LINKS.map(([id, label], index) => (
                <a
                  key={id}
                  href={`#${id}`}
                  className={active === id ? 'on' : ''}
                  aria-current={active === id ? 'page' : undefined}
                  onClick={(e) => { e.preventDefault(); closeMenu(false); go(id); }}
                >
                  <span className="drawerLinkNum">{String(index + 1).padStart(2, '0')}</span>
                  {label}
                  <span className="drawerArrow" aria-hidden="true"><ArrowUpRight /></span>
                </a>
              ))}
            </nav>
          </>
        )}

        <div className="drawerActions">
          <NavActions
            user={user}
            onLogin={closeThen(onLogin)}
            onLogout={closeThen(onLogout)}
            onMine={closeThen(onMine)}
            onBook={closeThen(onBook)}
          />
        </div>

        <div className="drawerSettings" aria-label="Display settings">
          <FontColorControl />
          <ThemeControl />
        </div>

        <div className="drawerContact">
          <span className="drawerSectionLabel">Contact</span>
          <a href={`tel:${phone}`}><PhoneIcon /> {pretty}</a>
          <a href={wa} target="_blank" rel="noreferrer"><WhatsAppIcon /> WhatsApp</a>
          <a href={`mailto:${TURF.email}`}><MailIcon /> {TURF.email}</a>
          <p className="drawerNote">{TURF.address} · Open daily {TURF.shortHours}</p>
        </div>
      </aside>
    </header>
  );
}
