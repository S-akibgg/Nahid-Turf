import { useEffect, useState } from 'react';
import { api } from './api.js';
import { TURF } from './siteInfo.js';
import './footer.css';

// Demo handles — replace with your real pages when you create them.
const SOCIAL = [
  ['Instagram', 'https://instagram.com/nahidturf.arena'],
  ['Facebook', 'https://facebook.com/nahidturf.arena'],
  ['TikTok', 'https://tiktok.com/@nahidturf.arena'],
  ['YouTube', 'https://youtube.com/@nahidturf.arena'],
];

// Quick links — the ones with a target open their own page; the rest are placeholders.
const LINKS = [
  ['💳', 'Rates & Membership Packages', 'amenities'],
  ['🏆', 'Tournaments & Corporate Events', null],
  ['📸', 'Facility Gallery', 'gallery'],
  ['👟', 'Turf Rules & Footwear Guidelines', null],
];

// Inline SVG icons (stroke style, coloured by currentColor) — no icon library needed.
const Icon = {
  instagram: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  ),
  facebook: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
    </svg>
  ),
  tiktok: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.53.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
    </svg>
  ),
  youtube: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17" /><path d="m10 15 5-3-5-3z" />
    </svg>
  ),
};

export default function Footer({ onBook, onNavigate, faq = false }) {
  // Real phone = the platform's bKash number from the server's .env (same one customers pay to).
  const [pay, setPay] = useState({});
  useEffect(() => { api('/config').then(setPay).catch(() => {}); }, []);
  const phone = /^01\d{9}$/.test(pay.bkash || '') ? pay.bkash : TURF.phone;
  const pretty = phone.length === 11 ? `${phone.slice(0, 5)}-${phone.slice(5)}` : phone;
  const digits = phone.replace(/\D/g, '').replace(/^0/, '880'); // 017… → 88017…
  const wa = `https://wa.me/${digits}`;
  const maps = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(TURF.address);
  const goBook = (e) => { e.preventDefault(); onBook?.(); };
  const goPage = (e, id) => { e.preventDefault(); onNavigate?.(id); };

  return (
    <footer className="siteFoot" id="contact">
      {/* ---- pre-footer CTA banner ---- */}
      <div className="ctaBand">
        <div className="ctaText">
          <p className="live"><span className="dot" aria-hidden="true" />Live slots · real-time availability</p>
          <h2>Ready for Kickoff?</h2>
          <p>Check live slot availability and lock in your pitch.</p>
        </div>
        <div className="ctaBtns">
          <button className="fbtn go" onClick={goBook}>Book a Slot Now</button>
          <a className="fbtn ghost" href={wa} target="_blank" rel="noreferrer">WhatsApp Us</a>
        </div>
      </div>

      {/* ---- 4-column grid ---- */}
      <div className="footCols">
        {/* 1 — brand & hours */}
        <div className="col">
          <div className="brandRow">
            <span className="logo">⚽</span>
            <b>{TURF.name}</b>
          </div>
          <p className="footTag">{TURF.tagline}</p>
          <p className="footHours">{TURF.hours}</p>
          <div className="social">
            {SOCIAL.map(([label, href]) => (
              <a key={label} href={href} target="_blank" rel="noreferrer" aria-label={label} title={label}>{Icon[label.toLowerCase()]}</a>
            ))}
          </div>
        </div>

        {/* 2 — quick links */}
        <div className="col">
          <h4>Quick Links</h4>
          <a className="ql hot" href="#turfs" onClick={goBook}>Book a Pitch <span>→</span></a>
          {faq && <a className="ql" href="#faq" onClick={(e) => goPage(e, 'faq')}><span className="qlic">❓</span>FAQs &amp; Matchday Help</a>}
          {faq && <a className="ql" href="#contact" onClick={(e) => goPage(e, 'contact')}><span className="qlic">📩</span>Complaint Box</a>}
          {LINKS.map(([ic, l, target]) => (
            <a
              key={l}
              className="ql"
              href={target ? `#${target}` : '#'}
              onClick={target ? (e) => goPage(e, target) : undefined}
            >
              <span className="qlic">{ic}</span>{l}
            </a>
          ))}
        </div>

        {/* 3 — location & direct contact */}
        <div className="col">
          <h4>Visit &amp; Contact</h4>
          <p className="crow">
            <span>📍</span>
            <span>
              {TURF.address}<br />
              <a className="glink" href={maps} target="_blank" rel="noreferrer">Get Directions (Google Maps) ↗</a>
            </span>
          </p>
          <p className="crow"><span>📞</span><a href={`tel:+${digits}`}>{pretty}</a></p>
          <p className="crow"><span>💬</span><a href={wa} target="_blank" rel="noreferrer">Chat on WhatsApp</a></p>
          <p className="crow"><span>✉️</span><a href={`mailto:${TURF.email}`}>{TURF.email}</a></p>
        </div>
      </div>

      {/* ---- bottom legal bar ---- */}
      <div className="legal">
        <span>© 2026 {TURF.name}. All Rights Reserved.</span>
        <nav>
          <a href="#">Privacy Policy</a><i>|</i>
          <a href="#">Terms &amp; Conditions</a><i>|</i>
          <a href="#">Rain &amp; Cancellation Policy</a>
        </nav>
      </div>
    </footer>
  );
}
