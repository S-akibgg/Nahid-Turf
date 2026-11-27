import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import db from './db.js';
import { UserStore } from './UserStore.js';

// All user records live behind this class.
const userStore = new UserStore(db);

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 32 || /change.?me|replace.?me|example/i.test(SECRET)) {
  console.error('Set JWT_SECRET to a unique random value of at least 32 characters.');
  process.exit(1);
}

const CLIENT_DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');

const app = express();
// A typo like NODE_ENV=prod would silently disable every production protection,
// so refuse unknown values instead of treating them as development.
const NODE_ENV = process.env.NODE_ENV || 'development';
if (!['development', 'production', 'test'].includes(NODE_ENV))
  throw new Error(`NODE_ENV must be development, production, or test (got "${NODE_ENV}")`);
const isProduction = NODE_ENV === 'production';
if (!isProduction)
  console.warn(JSON.stringify({ event: 'development_mode_warning', message: 'Bot checks are skipped, cookies are not Secure, and reset links are logged. Set NODE_ENV=production on the live server.' }));
const configuredValue = (value) => typeof value === 'string' && value.trim() !== '' && !/^(replace|your_|example)/i.test(value.trim());
const bkashConfigured = () => ['BKASH_BASE_URL', 'BKASH_APP_KEY', 'BKASH_APP_SECRET', 'BKASH_USERNAME', 'BKASH_PASSWORD', 'BKASH_CALLBACK_URL']
  .every((key) => configuredValue(process.env[key]));
const trustProxy = process.env.TRUST_PROXY_HOPS;
if (trustProxy) {
  const hops = Number(trustProxy);
  if (!Number.isInteger(hops) || hops < 1 || hops > 5) throw new Error('TRUST_PROXY_HOPS must be an integer from 1 to 5');
  app.set('trust proxy', hops);
} else if (isProduction)
  console.warn(JSON.stringify({ event: 'proxy_hops_unset', message: 'Behind Cloudflare/Nginx? Set TRUST_PROXY_HOPS to the exact hop count so IP rate limits work correctly.' }));
if (isProduction && (!configuredValue(process.env.CLIENT_URL) || !configuredValue(process.env.FRONTEND_URL)
  || !configuredValue(process.env.TURNSTILE_SECRET_KEY) || !configuredValue(process.env.TURNSTILE_SITE_KEY)
  || !bkashConfigured() || !configuredValue(process.env.SMTP_HOST) || !configuredValue(process.env.EMAIL_FROM))) {
  throw new Error('Production requires CLIENT_URL, FRONTEND_URL, Turnstile keys, bKash credentials/callback, SMTP_HOST and EMAIL_FROM');
}
// Process-local SSE fan-out. Persisted notifications let clients recover after reconnects.
const ownerStreams = new Map();
const emitOwner = (ownerId, event, data) => {
  for (const res of ownerStreams.get(Number(ownerId)) || []) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
};
// Allowed browser origins for the web client.
const CLIENT_ORIGINS = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim()).filter(Boolean).map((origin) => {
    const parsed = new URL(origin);
    if (parsed.origin !== origin.replace(/\/$/, '') || parsed.username || parsed.password || parsed.search || parsed.hash)
      throw new Error('CLIENT_URL values must be origins only (scheme and hostname, optional port)');
    return parsed.origin;
  });
if (isProduction && CLIENT_ORIGINS.some((origin) => !origin.startsWith('https://')))
  throw new Error('Production CLIENT_URL entries must use HTTPS');

// Password-reset links point at this origin. It defaults to the first allowed client origin.
const frontendUrlInput = (process.env.FRONTEND_URL || CLIENT_ORIGINS[0]).replace(/\/+$/, '');
let FRONTEND_URL;
try {
  const parsed = new URL(frontendUrlInput);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password
    || parsed.search || parsed.hash || parsed.pathname !== '/'
    || (isProduction && parsed.protocol !== 'https:'))
    throw new Error('invalid origin');
  FRONTEND_URL = parsed.origin;
} catch {
  throw new Error('FRONTEND_URL must be a clean HTTP(S) origin, e.g. http://localhost:5173');
}
const EMAIL_FROM = process.env.EMAIL_FROM || 'Nahid Turf <no-reply@localhost>';
// Development logs the link to the console; production sends real email via SMTP.
const mailTransport = isProduction ? nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: Number(process.env.SMTP_PORT || 587) === 465,
  ...(process.env.SMTP_USER ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } } : {}),
  connectionTimeout: 10_000,
}) : null;

// Optional AI gateway. The provider key never leaves this server. The browser
// only ever receives plain text through /api/ai/chat.
const AI_API_KEY = process.env.AI_API_KEY || '';
const AI_MODEL = process.env.AI_MODEL || 'gpt-4o-mini';
const AI_ENABLED = configuredValue(AI_API_KEY) && configuredValue(process.env.AI_BASE_URL);
let AI_ENDPOINT = '';
if (AI_ENABLED) {
  try {
    const url = new URL(process.env.AI_BASE_URL);
    if ((isProduction && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash)
      throw new Error('invalid base URL');
    AI_ENDPOINT = `${url.origin}${url.pathname.replace(/\/$/, '')}/chat/completions`;
  } catch {
    throw new Error('AI_BASE_URL must be a clean HTTP(S) base URL (HTTPS in production), e.g. https://api.openai.com/v1');
  }
}
const bounded = (value, fallback, min, max) => Math.min(Math.max(Number(value) || fallback, min), max);
const AI_MAX_INPUT = bounded(process.env.AI_MAX_INPUT_CHARS, 4000, 200, 20000);
const AI_MAX_OUTPUT = bounded(process.env.AI_MAX_OUTPUT_CHARS, 2000, 200, 8000);
const AI_DAILY_LIMIT = bounded(process.env.AI_DAILY_LIMIT, 20, 1, 500);
const AI_TIMEOUT_MS = bounded(process.env.AI_TIMEOUT_MS, 20_000, 1000, 60_000);
app.disable('x-powered-by');
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], baseUri: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"],
    scriptSrc: ["'self'", 'https://challenges.cloudflare.com'],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
    imgSrc: ["'self'", 'data:', 'https:'], mediaSrc: ["'self'", 'data:', 'blob:'],
    connectSrc: ["'self'", ...CLIENT_ORIGINS, 'https://challenges.cloudflare.com'],
    frameSrc: ['https://challenges.cloudflare.com'],
    ...(isProduction ? { upgradeInsecureRequests: [] } : {}),
  } },
}));
app.use(cors({ origin(origin, callback) { callback(null, !origin || CLIENT_ORIGINS.includes(origin)); },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Native-App'], credentials: true, maxAge: 600 }));
app.use(express.json({ limit: '32kb', strict: true }));
app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  const isReviewPhotoUpload = req.method === 'POST' && /^\/api\/reviews\/\d+\/photos$/.test(req.path);
  if (isReviewPhotoUpload) {
    if (!req.is('application/octet-stream')) return res.status(415).json({ error: 'Photo must be sent as binary image data' });
    return next();
  }
  if (req.path.startsWith('/api/') && ['POST', 'PUT', 'PATCH'].includes(req.method) && !req.is('application/json'))
    return res.status(415).json({ error: 'Content-Type must be application/json' });
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)))
    return res.status(400).json({ error: 'Request body must be a JSON object' });
  next();
});
app.use((req, res, next) => {
  const started = Date.now();
  res.on('finish', () => console.info(JSON.stringify({ requestId: req.requestId, method: req.method, path: req.path, status: res.statusCode, durationMs: Date.now() - started })));
  next();
});
const limitHandler = (_req, res) => res.status(429).json({ error: 'Too many requests. Please try again later.' });
const generalLimiter = rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: 'draft-8', legacyHeaders: false, handler: limitHandler });
const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, handler: limitHandler });
const bookingLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false, handler: limitHandler });
// Password reset is limited per IP by express-rate-limit, and per email below.
const passwordResetLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, handler: limitHandler });
// Write operations other than bookings get their own ceiling; long-lived SSE streams get a low one.
const writeLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, handler: limitHandler });
const streamLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, handler: limitHandler });
const aiLimiter = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, handler: limitHandler });
app.use('/api', generalLimiter);

// ---------- password reset helpers ----------
const RESET_MESSAGE = "If that email exists, we've sent a reset link.";
const RESET_TTL_MS = 30 * 60_000;
const resetEmailAttempts = new Map();
const allowResetEmail = (email) => {
  const now = Date.now();
  for (const [key, value] of resetEmailAttempts) if (value.expiresAt <= now) resetEmailAttempts.delete(key);
  let entry = resetEmailAttempts.get(email);
  if (!entry) { entry = { count: 0, expiresAt: now + 15 * 60_000 }; resetEmailAttempts.set(email, entry); }
  if (entry.count >= 5) return false;
  entry.count += 1;
  return true;
};
const htmlEscape = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch]);
const resetTokenHash = (token) => createHash('sha256').update(token).digest('hex');
const sendResetEmail = async (email, name, link) => {
  if (!mailTransport) {
    // Development only: never log the message body, password, or token hash — just the link.
    console.info(JSON.stringify({ event: 'password_reset_link_dev', url: link }));
    return;
  }
  const firstName = htmlEscape(String(name || '').split(/\s+/)[0] || 'there');
  await mailTransport.sendMail({
    from: EMAIL_FROM,
    to: email,
    subject: 'Reset your Nahid Turf password',
    text: `Hi ${firstName},\n\nUse this link within 30 minutes to reset your Nahid Turf password:\n${link}\n\nIf you did not ask for this, you can ignore this email.\n`,
    html: `<p>Hi ${firstName},</p><p>Use this link within 30 minutes to reset your Nahid Turf password:</p><p><a href="${htmlEscape(link)}">Reset my password</a></p><p>If you did not ask for this, you can ignore this email.</p>`,
  });
};

// ---------- helpers ----------
const PHONE = /^01[3-9]\d{8}$/;
// Dynamic pricing: Day/off-peak 06:00–16:59, Floodlight/peak 17:00–05:59.
// The turf day runs 6 AM–6 AM, so minute values >= 1440 are the next calendar day's early hours.
const periodOf = (h) => (h < 6 ? 'midnight' : h < 15 ? 'day' : h < 18 ? 'afternoon' : 'night');
const num = (v, d) => (v === '' || v == null ? d : Number(v));
const FORMAT_RATES = {
  '5v5': { day: 1200, peak: 1500 },
  '7v7': { day: 1400, peak: 1700 },
};
const isPeakMinute = (m) => {
  const minute = ((Number(m) % 1440) + 1440) % 1440;
  return minute >= 17 * 60 || minute < 6 * 60;
};
const slotPeriod = (m) => (isPeakMinute(m) ? 'peak' : 'day');
const formatUnitPrice = (f) => FORMAT_RATES[f] || null;
// Legacy fallback for bookings saved before the format/rate table existed.
// m = slot start in minutes from the turf day's 00:00 (1500 = 01:00 the next night, same turf date)
const hourPrice = (t, m) =>
  Number({ day: t.price_per_hour, afternoon: t.price_afternoon, night: t.price_night, midnight: t.price_midnight }[periodOf(Math.floor(m / 60) % 24)]) || t.price_per_hour;
const slotUnitPrice = (t, m, format) => {
  const rates = FORMAT_RATES[format];
  return rates ? rates[slotPeriod(m)] : hourPrice(t, m);
};
const slotPrices = (turf, slots, format) => slots.map((sl) => slotUnitPrice(turf, sl.start_min, format));
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

// ---------- zod request validation ----------
// Schemas check shape and types here; the existing route checks still enforce
// the site's business rules (name/phone/password rules, slot times, amounts…).
// .passthrough() keeps the honeypot and Turnstile fields for those checks.
const numLike = z.union([z.number(), z.string()]);
const idLike = z.union([z.number().int().nonnegative(), z.string().regex(/^\d{1,9}$/)]);
const slotLike = z.object({ date: z.string(), start_min: z.number().int() });
const botFields = { turnstile_token: z.string().optional(), website: z.string().optional() };
const body = (shape) => z.object(shape).passthrough();
const schemas = {
  register: body({ name: z.string(), email: z.string().max(254), phone: z.string().optional(), password: z.string(), role: z.literal('client').optional(), ...botFields }),
  login: body({ email: z.string(), password: z.string(), phone: z.string().optional(), ...botFields }),
  forgotPassword: body({ email: z.string().max(254), ...botFields }),
  resetPassword: body({ token: z.string().regex(/^[a-f0-9]{64}$/), password: z.string().min(8).max(72) }),
  review: body({ booking_id: idLike, rating: z.coerce.number(), comment: z.string() }),
  turf: body({
    name: z.string(), location: z.string(), price_per_hour: numLike,
    description: z.string().optional(), image: z.string().optional(),
    open_hour: numLike.optional(), close_hour: numLike.optional(),
    bkash_number: z.string().optional(), nagad_number: z.string().optional(),
    phone: z.string().optional(), amenities: z.string().optional(),
    price_afternoon: numLike.optional(), price_night: numLike.optional(), price_midnight: numLike.optional(),
    slot_minutes: numLike.optional(),
  }),
  booking: body({ turf_id: idLike, slots: z.array(slotLike).min(1).max(2), payment_method: z.string(), trx_id: z.string(), coupon_code: z.string().optional(), format: z.string(), ...botFields }),
  couponCheck: body({ turf_id: idLike, slots: z.array(slotLike).min(1).max(2), coupon_code: z.string().optional(), format: z.string() }),
  bkashCreate: body({ turf_id: idLike, slots: z.array(slotLike).min(1).max(2), format: z.string(), coupon_code: z.string().optional(), ...botFields }),
  blockSlot: body({ date: z.string(), start_min: z.number().int() }),
  monthMode: body({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), mode: z.enum(['open', 'preview', 'closed']) }),
  ownerCancel: body({ status: z.literal('cancelled') }),
  managerCancel: body({ action: z.literal('cancel') }),
  managerPayment: body({ payment_method: z.string(), trx_id: z.string(), action: z.enum(['approve', 'reject']) }),
  coupon: body({ code: z.string(), type: z.enum(['percent', 'fixed']), value: numLike, min_total: numLike.optional(), max_uses: numLike.optional(), expires: z.string().optional() }),
  couponActive: body({ active: z.union([z.boolean(), z.literal(0), z.literal(1)]) }),
  complaint: body({ message: z.string() }),
  aiChat: body({ prompt: z.string().min(1).max(20000) }),
  supabaseAuth: body({ access_token: z.string().min(20).max(4096) }),
  empty: body({}),
};
const validBody = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const first = result.error.issues?.[0];
    return bad(res, `Invalid request: ${String(first?.message || 'bad input').slice(0, 120)}`);
  }
  req.body = result.data;
  next();
};

// ---------- failed-login slowdown + temporary lock ----------
// Keys are never stored in logs or responses; only counters and timestamps live here.
const loginFailures = new Map();
const loginEmailFailures = new Map();
const LOGIN_WINDOW = 15 * 60_000;
const LOGIN_DELAY_AFTER = 3;
const LOGIN_LOCK_AFTER = 8;
const DUMMY_HASH = bcrypt.hashSync(randomBytes(32).toString('hex'), 12);
const trimLoginMaps = (now) => {
  for (const [key, value] of loginFailures) if (value.expiresAt <= now) loginFailures.delete(key);
  for (const [key, value] of loginEmailFailures) if (value.expiresAt <= now) loginEmailFailures.delete(key);
};
const loginKey = (req, email) => `${req.ip || 'unknown'}|${email}`;
const isLoginLocked = (key) => (loginFailures.get(key)?.lockedUntil || 0) > Date.now();
const recordLoginFailure = (key, email) => {
  const now = Date.now();
  trimLoginMaps(now);
  const pair = loginFailures.get(key) || { count: 0, expiresAt: now + LOGIN_WINDOW, lockedUntil: 0 };
  pair.count += 1;
  loginFailures.set(key, pair);
  const perEmail = loginEmailFailures.get(email) || { count: 0, expiresAt: now + LOGIN_WINDOW };
  perEmail.count += 1;
  loginEmailFailures.set(email, perEmail);
  if (pair.count >= LOGIN_LOCK_AFTER) { pair.lockedUntil = now + LOGIN_WINDOW; return true; }
  return false;
};
const loginSlowdown = (email) => {
  const count = loginEmailFailures.get(email)?.count || 0;
  return count >= LOGIN_DELAY_AFTER ? Math.min(count - LOGIN_DELAY_AFTER + 1, 6) * 250 : 0;
};
const clearLoginFailures = (key, email) => { loginFailures.delete(key); loginEmailFailures.delete(email); };

let bkashTokenCache = null;
let bkashTokenRequest = null;
const bkashBaseUrl = () => {
  const value = process.env.BKASH_BASE_URL?.trim();
  if (!value) throw new Error('bKash is not configured');
  const url = new URL(value);
  if (url.protocol !== 'https:' || !['tokenized.sandbox.bka.sh', 'tokenized.pay.bka.sh'].includes(url.hostname)
    || url.port || url.username || url.password || url.search || url.hash)
    throw new Error('BKASH_BASE_URL must be a clean HTTPS URL');
  return url.toString().replace(/\/$/, '');
};
const bkashCall = async (endpoint, { token, body, headers = {} } = {}) => {
  const response = await fetch(`${bkashBaseUrl()}${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json',
      ...(token && { Authorization: token, 'X-App-Key': process.env.BKASH_APP_KEY }),
      ...headers,
    },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || (data.statusCode && !['0000', '200'].includes(String(data.statusCode)))) {
    const error = new Error(`bKash API returned ${response.status} (${String(data.statusCode || 'no status code')})`);
    error.providerStatus = response.status;
    throw error;
  }
  return data;
};
const bkashToken = async () => {
  if (bkashTokenCache && bkashTokenCache.expiresAt > Date.now() + 30_000) return bkashTokenCache.value;
  if (bkashTokenRequest) return bkashTokenRequest;
  bkashTokenRequest = (async () => {
    const data = await bkashCall('/tokenized/checkout/token/grant', {
      headers: { username: process.env.BKASH_USERNAME, password: process.env.BKASH_PASSWORD },
      body: { app_key: process.env.BKASH_APP_KEY, app_secret: process.env.BKASH_APP_SECRET },
    });
    if (typeof data.id_token !== 'string' || !data.id_token) throw new Error('bKash did not return an access token');
    const expiresIn = Math.max(60, Math.min(Number(data.expires_in) || 3600, 86_400));
    bkashTokenCache = { value: data.id_token, expiresAt: Date.now() + (expiresIn - 30) * 1000 };
    return data.id_token;
  })().finally(() => { bkashTokenRequest = null; });
  return bkashTokenRequest;
};
const bkashPaymentCall = async (endpoint, body) => {
  try { return await bkashCall(endpoint, { token: await bkashToken(), body }); }
  catch (error) {
    if (![401, 403].includes(error.providerStatus)) throw error;
    bkashTokenCache = null;
    return bkashCall(endpoint, { token: await bkashToken(), body });
  }
};
// Registration rules — the browser mirrors these, but the server is the final check.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const nameProblem = (name) => {
  if (name.length < 2) return 'Name must be at least 2 characters';
  if (name.length > 60) return 'Name must be 60 characters or fewer';
  if (!/^[\p{L}\p{M}][\p{L}\p{M}.'’ -]*$/u.test(name))
    return 'Name can only contain letters, spaces, dots, apostrophes and hyphens';
  return '';
};
const passwordProblem = (password) => {
  if (typeof password !== 'string' || password.length < 8) return 'Password must be at least 8 characters';
  if (Buffer.byteLength(password, 'utf8') > 72) return 'Password is too long (maximum 72 bytes)';
  if (!/[a-z]/.test(password)) return 'Password must include a lowercase letter';
  if (!/[A-Z]/.test(password)) return 'Password must include an uppercase letter';
  if (!/\d/.test(password)) return 'Password must include a number';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Password must include a symbol';
  return '';
};
const phoneProblem = (phone) =>
  PHONE.test(phone) ? '' : 'Enter a valid 11-digit phone number (01XXXXXXXXX)';
const paymentNumber = (method) => process.env[`PAY_${method.toUpperCase()}`]?.trim() || '';
const wrap = (fn) => (req, res, next) => Promise.resolve()
  .then(() => fn(req, res, next))
  .catch((e) => {
    console.error(JSON.stringify({ requestId: req.requestId, error: e?.message || 'Unknown error', stack: e?.stack }));
    if (!res.headersSent) bad(res, 'Server error', 500);
  });
const session = (u) => {
  const safe = userStore.session(u);
  return {
    token: jwt.sign({ id: safe.id, ver: Number(u.token_version || 0) }, SECRET, { expiresIn: '2h', algorithm: 'HS256', issuer: 'nahid-turf', audience: 'nahid-turf-web' }),
    user: safe,
  };
};
// __Host- cookies are rejected by browsers unless they are Secure, Path=/ and
// have no Domain — exactly the flags we use in production.
const SESSION_COOKIE = isProduction ? '__Host-nahid_session' : 'nahid_session';
const cookieOptions = { httpOnly: true, secure: isProduction, sameSite: 'strict', path: '/' };
const readSessionCookie = (req) => {
  const pair = (req.headers.cookie || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (!pair) return '';
  try { return decodeURIComponent(pair.slice(SESSION_COOKIE.length + 1)); }
  catch { return ''; }
};
const issueSession = (req, res, account) => {
  const value = session(account);
  if (req.get('x-native-app') === 'true') return value;
  res.cookie(SESSION_COOKIE, value.token, { ...cookieOptions, maxAge: 2 * 60 * 60 * 1000 });
  return { user: value.user };
};
const auth = (req, res, next) => {
  try {
    const authorization = req.get('authorization') || '';
    if (authorization.length > 4096) return bad(res, 'Login required', 401);
    const bearerToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const cookieToken = readSessionCookie(req);
    const token = bearerToken || cookieToken;
    if (!token || token.length > 4096) return bad(res, 'Login required', 401);
    if (!bearerToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const origin = req.get('origin');
      if (!origin || !CLIENT_ORIGINS.includes(origin)) return bad(res, 'Request origin not allowed', 403);
    }
    const claims = jwt.verify(token, SECRET, { algorithms: ['HS256'], issuer: 'nahid-turf', audience: 'nahid-turf-web' });
    if (!Number.isSafeInteger(claims.id) || claims.id < 1) return bad(res, 'Login required', 401);
    const account = userStore.getById(claims.id);
    if (!account) return bad(res, 'Login required', 401);
    // A password reset bumps token_version, so every previously issued session is rejected.
    if ((Number.isInteger(claims.ver) ? claims.ver : 0) !== Number(account.token_version || 0))
      return bad(res, 'Login required', 401);
    req.user = { ...userStore.session(account), role: account.is_manager ? 'manager' : account.role };
    next();
  } catch { bad(res, 'Login required', 401); }
};
const only = (role) => (req, res, next) =>
  req.user.role === role ? next() : bad(res, 'Not allowed', 403);
const ownTurf = (req) =>
  db.prepare('SELECT * FROM turfs WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
const positiveId = (value) => /^[1-9]\d{0,8}$/.test(String(value ?? '')) ? Number(value) : null;
const isDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
};
const dhakaDateParts = () => Object.fromEntries(new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit',
}).formatToParts(new Date()).map(({ type, value }) => [type, value]));
const dhakaDate = () => {
  const { year, month, day } = dhakaDateParts();
  return `${year}-${month}-${day}`;
};
const isoWeekRange = (value) => {
  if (typeof value !== 'string' || !/^(\d{4})-W(\d{2})$/.test(value)) return null;
  const [, yearText, weekText] = value.match(/^(\d{4})-W(\d{2})$/);
  const year = Number(yearText), week = Number(weekText);
  if (week < 1 || week > 53) return null;
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const startDate = new Date(jan4);
  startDate.setUTCDate(4 - ((jan4.getUTCDay() + 6) % 7) + ((week - 1) * 7));
  const thursday = new Date(startDate);
  thursday.setUTCDate(thursday.getUTCDate() + 3);
  if (thursday.getUTCFullYear() !== year) return null;
  const endDate = new Date(startDate);
  endDate.setUTCDate(endDate.getUTCDate() + 7);
  return { start: startDate.toISOString().slice(0, 10), end: endDate.toISOString().slice(0, 10) };
};
const dhakaIsoWeek = () => {
  const day = new Date(`${dhakaDate()}T00:00:00Z`);
  const weekday = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - weekday + 3);
  const year = day.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week1 = new Date(jan4);
  week1.setUTCDate(4 - ((jan4.getUTCDay() + 6) % 7));
  const week = 1 + Math.round((day - week1) / 604800000);
  return `${year}-W${String(week).padStart(2, '0')}`;
};
const ownerRevenueRange = (query) => {
  const period = query.period || 'daily';
  if (period === 'daily') {
    const value = query.date || dhakaDate();
    if (!isDate(value)) return null;
    const next = new Date(`${value}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    return { period, value, start: value, end: next.toISOString().slice(0, 10) };
  }
  if (period === 'weekly') {
    const value = query.week || dhakaIsoWeek();
    const range = isoWeekRange(value);
    return range ? { period, value, ...range } : null;
  }
  if (period === 'monthly') {
    const value = query.month || dhakaDate().slice(0, 7);
    if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return null;
    const [year, month] = value.split('-').map(Number);
    const endDate = new Date(Date.UTC(year, month, 1));
    return { period, value, start: `${value}-01`, end: endDate.toISOString().slice(0, 10) };
  }
  return null;
};
const checkHoneypot = (req, res) => {
  if (typeof req.body.website === 'string' && req.body.website.trim()) {
    bad(res, 'Invalid request', 400);
    return false;
  }
  return true;
};
const verifyBot = async (token, req) => {
  if (!process.env.TURNSTILE_SECRET_KEY) return !isProduction;
  if (typeof token !== 'string' || token.length < 20 || token.length > 2048) return false;
  try {
    const form = new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY, response: token });
    const ip = req.ip;
    if (ip) form.set('remoteip', ip);
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: form, signal: AbortSignal.timeout(5000),
    });
    const result = await response.json();
    if (!response.ok || !result.success) return false;
    const expectedHosts = CLIENT_ORIGINS.map((origin) => new URL(origin).hostname);
    return expectedHosts.includes(result.hostname);
  } catch (error) {
    console.error(JSON.stringify({ requestId: req.requestId, event: 'turnstile_verification_failed', error: error?.message }));
    return false;
  }
};
// Current turf date and minutes (turf day runs 6 AM to 6 AM), in Bangladesh time unless TIMEZONE is set in .env
const TZ = process.env.TIMEZONE || 'Asia/Dhaka';
const turfNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const hour = Number(p.hour);
  const d = new Date(`${p.year}-${p.month}-${p.day}T00:00:00Z`);
  if (hour < 6) d.setUTCDate(d.getUTCDate() - 1);
  return { date: d.toISOString().slice(0, 10), minutes: hour * 60 + Number(p.minute) + (hour < 6 ? 1440 : 0) };
};
// Formats a stored UTC timestamp as a date + time in the turf's timezone.
const whenInTz = (value) => {
  const iso = String(value).includes('T') ? String(value) : String(value).replace(' ', 'T') + 'Z';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};
const validSlot = (turf, date, m) => {
  if (!isDate(date)) return 'date must be a real YYYY-MM-DD calendar date';
  const now = turfNow();
  if (date < now.date) return 'Date is in the past';
  const daysAhead = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${now.date}T00:00:00Z`)) / 86400000);
  if (daysAhead > 2) return 'Online booking is available for today and the next 2 days';
  const dur = turf.slot_minutes || 60, from = turf.open_hour * 60;
  if (!Number.isInteger(m) || m < from || m + dur > turf.close_hour * 60 || (m - from) % dur) return 'Invalid time slot';
  if (date === now.date && m <= now.minutes) return 'That time has already passed';
  const mode = db.prepare('SELECT mode FROM turf_months WHERE turf_id = ? AND month = ?').get(turf.id, date.slice(0, 7))?.mode || 'open';
  if (mode === 'closed') return 'Bookings are closed for this month';
  if (mode === 'preview') return 'Booking is not open yet for this month (preview only)';
};
// Clients may cancel pending bookings until 3 hours before kick-off.
const CANCEL_CUTOFF_MIN = 3 * 60;
const minutesUntilStart = (date, startMin, now = turfNow()) => {
  const day = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${now.date}T00:00:00Z`)) / 86400000);
  return day * 1440 + Number(startMin) - now.minutes;
};
// Works out the discount from a coupon code. The server always recalculates, never trusting the browser.
// A coupon can never take off more than 90% of the total.
function applyCoupon(code, userId, prices) {
  const total = prices.reduce((a, b) => a + b, 0);
  if (!code || !String(code).trim()) return { total, discount: 0, final: total, parts: prices.map(() => 0) };
  const c = db.prepare('SELECT * FROM coupons WHERE code = ?').get(String(code).trim().toUpperCase());
  if (!c || !c.active) return { error: 'Invalid coupon code' };
  if (c.expires && c.expires < new Date().toISOString().slice(0, 10)) return { error: 'This coupon has expired' };
  if (total < c.min_total) return { error: `This coupon needs a minimum total of ৳${c.min_total}` };
  const live = "payment_status IN ('submitted','paid','processing')";
  const used = db.prepare(`SELECT COUNT(DISTINCT payment_method || trx_id) AS n FROM bookings WHERE coupon_code = ? AND ${live}`).get(c.code).n;
  if (c.max_uses != null && used >= c.max_uses) return { error: 'This coupon has reached its usage limit' };
  if (db.prepare(`SELECT 1 FROM bookings WHERE coupon_code = ? AND user_id = ? AND ${live}`).get(c.code, userId))
    return { error: 'You have already used this coupon' };
  const raw = c.type === 'percent' ? Math.round((total * c.value) / 100) : c.value;
  const discount = Math.min(raw, Math.floor(total * 0.9));
  const parts = prices.map((p) => Math.floor((discount * p) / total));
  parts[0] += discount - parts.reduce((a, b) => a + b, 0);
  return { coupon: c.code, total, discount, final: total - discount, parts };
}
const insertRow = (turf, userId, date, m, status, pay = {}) =>
  db.prepare(
    'INSERT INTO bookings(turf_id,user_id,date,start_hour,start_min,status,payment_method,trx_id,payment_status,coupon_code,discount,format) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(turf.id, userId, date, Math.floor(m / 60), m, status, pay.method ?? null, pay.trx ?? null, pay.paymentStatus ?? (pay.method ? 'submitted' : 'unpaid'), pay.coupon ?? null, pay.discount ?? 0, pay.format ?? null);
const insertBooking = (res, turf, userId, date, m, status) => {
  try { res.status(201).json({ id: Number(insertRow(turf, userId, date, m, status).lastInsertRowid), status }); }
  catch { bad(res, 'Slot already taken', 409); }
};

const expireBkashPayments = () => {
  const expired = db.prepare("SELECT id FROM bkash_payments WHERE status IN ('creating','pending') AND expires_at <= ?")
    .all(new Date().toISOString());
  for (const payment of expired) {
    const cancelledIds = [];
    db.exec('BEGIN IMMEDIATE');
    try {
      const current = db.prepare("SELECT status,booking_ids,expires_at FROM bkash_payments WHERE id=?").get(payment.id);
      if (current && ['creating', 'pending'].includes(current.status) && Date.parse(current.expires_at) <= Date.now()) {
        const ids = JSON.parse(current.booking_ids);
        const cancel = db.prepare("UPDATE bookings SET status='cancelled', payment_status='rejected' WHERE id=? AND status='pending' AND payment_status='processing'");
        for (const id of ids) if (cancel.run(id).changes) cancelledIds.push(id);
        db.prepare("UPDATE bkash_payments SET status='expired', updated_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('creating','pending')").run(payment.id);
      }
      db.exec('COMMIT');
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
      throw error;
    }
    for (const id of cancelledIds) {
      const booking = db.prepare('SELECT b.date,t.owner_id FROM bookings b JOIN turfs t ON t.id=b.turf_id WHERE b.id=?').get(id);
      if (booking) emitOwner(booking.owner_id, 'booking-cancelled', { id, date: booking.date, status: 'cancelled' });
    }
  }
};

// ---------- auth ----------
app.post('/api/auth/register', authLimiter, validBody(schemas.register), wrap(async (req, res) => {
  if (!checkHoneypot(req, res)) return;
  if (!(await verifyBot(req.body.turnstile_token, req))) return bad(res, 'Bot check failed. Please try again.', 400);
  if (typeof req.body.name !== 'string' || typeof req.body.email !== 'string' || typeof req.body.password !== 'string' || (req.body.phone != null && typeof req.body.phone !== 'string'))
    return bad(res, 'Invalid registration details');
  const name = String(req.body.name || '').trim().replace(/\s+/g, ' ');
  const email = String(req.body.email || '').trim().toLowerCase();
  const phone = String(req.body.phone || '').replace(/\D/g, '').trim();
  const password = String(req.body.password || '');
  // Public signup only creates clients. Owner / manager accounts are staff-created.
  if (req.body.role && req.body.role !== 'client')
    return bad(res, 'Owner accounts are created by the turf manager', 403);
  const role = 'client';
  const nErr = nameProblem(name);
  if (nErr) return bad(res, nErr);
  if (email.length > 254 || !EMAIL_RE.test(email)) return bad(res, 'Enter a valid email address');
  const phErr = phoneProblem(phone);
  if (phErr) return bad(res, phErr);
  const pErr = passwordProblem(password);
  if (pErr) return bad(res, pErr);
  try {
    const r = userStore.create({ name, email, phone, passwordHash: bcrypt.hashSync(password, 12), role });
    res.status(201).json(issueSession(req, res, { id: Number(r.lastInsertRowid), name, role, phone }));
  } catch (e) {
    bad(res, e.message.includes('UNIQUE') ? 'Email already registered' : 'Could not register', 409);
  }
}));

app.post('/api/auth/login', authLimiter, validBody(schemas.login), wrap(async (req, res) => {
  if (!checkHoneypot(req, res)) return;
  if (!(await verifyBot(req.body.turnstile_token, req))) return bad(res, 'Bot check failed. Please try again.', 400);
  const email = String(req.body.email || '').trim().toLowerCase();
  const phone = String(req.body.phone || '').replace(/\D/g, '').trim();
  const password = String(req.body.password || '');
  const key = loginKey(req, email);
  if (isLoginLocked(key)) return bad(res, 'Too many requests. Please try again later.', 429);
  // Always run a bcrypt comparison (even for unknown emails) so response time
  // does not reveal whether an account exists.
  const u = userStore.getByEmail(email);
  const compared = bcrypt.compareSync(password, u?.password_hash || DUMMY_HASH);
  const passwordOk = !!u && !!password && compared;
  // Accounts created with a phone number must enter that exact number to log in.
  // Older accounts without a saved number keep working with email + password only.
  const phoneOk = !u?.phone || (!!phone && phone === u.phone);
  if (!passwordOk || !phoneOk) {
    const locked = recordLoginFailure(key, email);
    console.info(JSON.stringify({ requestId: req.requestId, event: 'login_failed', locked }));
    const pause = loginSlowdown(email);
    if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
    return bad(res, locked ? 'Too many requests. Please try again later.' : 'Wrong email, password, or phone number', locked ? 429 : 401);
  }
  clearLoginFailures(key, email);
  res.json(issueSession(req, res, u));
}));

app.get('/api/auth/me', auth, (req, res) => res.json({ user: req.user }));
app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE, cookieOptions);
  res.json({ ok: true });
});

// Bridge: exchange a verified Supabase access token for the existing Express
// session cookie. This keeps payments, Turnstile, AI and admin dashboards
// working while Supabase Auth owns login/signup on the website.
app.post('/api/auth/supabase', authLimiter, validBody(schemas.supabaseAuth), wrap((req, res) => {
  const bridgeSecret = process.env.SUPABASE_JWT_SECRET;
  if (!configuredValue(bridgeSecret)) return bad(res, 'Supabase bridge is not configured on the server.', 503);
  let claims;
  try {
    claims = jwt.verify(String(req.body.access_token), bridgeSecret, {
      algorithms: ['HS256'], audience: 'authenticated', issuer: undefined,
    });
  } catch { return bad(res, 'Invalid Supabase session', 401); }
  const uid = String(claims.sub || '');
  const email = String(claims.email || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uid) || !EMAIL_RE.test(email))
    return bad(res, 'Invalid Supabase session', 401);
  let account = db.prepare('SELECT * FROM users WHERE supabase_uid=?').get(uid) || userStore.getByEmail(email);
  if (!account) {
    const name = String(claims.user_metadata?.name || claims.full_name || email.split('@')[0])
      .trim().replace(/\s+/g, ' ').slice(0, 60);
    const result = userStore.create({
      name, email, phone: String(claims.user_metadata?.phone || '').replace(/\D/g, '').slice(0, 11),
      passwordHash: bcrypt.hashSync(randomBytes(32).toString('hex'), 12), role: 'client',
    });
    account = userStore.getById(Number(result.lastInsertRowid));
  }
  if (account.supabase_uid !== uid) db.prepare('UPDATE users SET supabase_uid=? WHERE id=?').run(uid, account.id);
  // user_metadata is writable by the user (including during signup), so it
  // must never grant an Express admin role. Only trusted app_metadata set by
  // an administrator through Supabase can do that.
  const claimRole = String(claims.app_metadata?.role || '').toLowerCase();
  if (['owner', 'manager'].includes(claimRole) && (!account.is_manager || account.role !== 'owner'))
    db.prepare("UPDATE users SET role='owner', is_manager=1 WHERE id=?").run(account.id);
  account = userStore.getById(account.id);
  res.json(issueSession(req, res, account));
}));

// Send a single-use, 30-minute reset link. The response is identical whether or
// not the account exists, and only a SHA-256 hash of the token is ever stored.
app.post('/api/auth/forgot-password', passwordResetLimiter, validBody(schemas.forgotPassword), wrap(async (req, res) => {
  if (!checkHoneypot(req, res)) return;
  if (!(await verifyBot(req.body.turnstile_token, req))) return bad(res, 'Bot check failed. Please try again.', 400);
  if (typeof req.body.email !== 'string') return bad(res, 'Enter your email address');
  const email = req.body.email.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return bad(res, 'Enter a valid email address');
  if (!allowResetEmail(email)) return bad(res, 'Too many requests. Please try again later.', 429);
  const account = userStore.getByEmail(email);
  if (account) {
    const token = randomBytes(32).toString('hex');
    const tokenHash = resetTokenHash(token);
    db.exec('BEGIN IMMEDIATE');
    try {
      // Only the newest link for an account stays usable.
      db.prepare('UPDATE password_reset_tokens SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND used_at IS NULL').run(account.id);
      db.prepare('INSERT INTO password_reset_tokens(user_id,token_hash,expires_at) VALUES(?,?,?)')
        .run(account.id, tokenHash, new Date(Date.now() + RESET_TTL_MS).toISOString());
      db.exec('COMMIT');
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
      throw error;
    }
    const link = `${FRONTEND_URL}/reset-password?token=${encodeURIComponent(token)}`;
    try { await sendResetEmail(account.email, account.name, link); }
    catch (error) {
      // Never expose delivery details to the client — the response stays generic.
      console.error(JSON.stringify({ requestId: req.requestId, event: 'password_reset_email_failed', error: error?.message }));
    }
  }
  res.json({ message: RESET_MESSAGE });
}));

// Consume a reset token exactly once, update the password, and invalidate all sessions.
app.post('/api/auth/reset-password', passwordResetLimiter, validBody(schemas.resetPassword), wrap((req, res) => {
  const { token, password } = req.body;
  const invalidLink = () => bad(res, 'This reset link is invalid or has expired.', 400);
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return invalidLink();
  if (typeof password !== 'string') return bad(res, 'Enter a new password');
  const problem = passwordProblem(password);
  if (problem) return bad(res, problem);
  const tokenHash = resetTokenHash(token);
  let resetUserId = null;
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db.prepare('SELECT * FROM password_reset_tokens WHERE token_hash=? AND used_at IS NULL').get(tokenHash);
    if (!row || Date.parse(row.expires_at) <= Date.now()) { db.exec('ROLLBACK'); return invalidLink(); }
    const account = userStore.getById(row.user_id);
    if (!account) { db.exec('ROLLBACK'); return invalidLink(); }
    resetUserId = account.id;
    db.prepare('UPDATE users SET password_hash=?, token_version=token_version+1 WHERE id=?')
      .run(bcrypt.hashSync(password, 12), account.id);
    db.prepare('UPDATE password_reset_tokens SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND used_at IS NULL').run(account.id);
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
    throw error;
  }
  res.clearCookie(SESSION_COOKIE, cookieOptions);
  // Audit without logging the email, token, or password.
  console.info(JSON.stringify({ requestId: req.requestId, event: 'password_reset_completed', userId: resetUserId }));
  res.json({ ok: true });
}));

// Optional AI gateway: login required, per-user daily quota, capped input/output,
// fixed timeout, and plain-text responses only. No AI key is ever sent to the browser.
app.post('/api/ai/chat', auth, aiLimiter, validBody(schemas.aiChat), wrap(async (req, res) => {
  if (!AI_ENABLED) return bad(res, 'AI is not configured on this server.', 503);
  const prompt = String(req.body.prompt || '').trim();
  if (!prompt || prompt.length > AI_MAX_INPUT)
    return bad(res, `Prompt must be between 1 and ${AI_MAX_INPUT} characters`);
  const day = dhakaDate();
  const used = db.prepare('SELECT requests FROM ai_usage WHERE user_id=? AND day=?').get(req.user.id, day)?.requests || 0;
  if (used >= AI_DAILY_LIMIT) return bad(res, 'Daily AI limit reached. Please try again tomorrow.', 429);
  try {
    const response = await fetch(AI_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${AI_API_KEY}` },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: Math.min(AI_MAX_OUTPUT, 1000),
        temperature: 0.4,
      }),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`provider returned ${response.status}`);
    const data = await response.json();
    // Keep it text-only. React renders this as text, never as raw HTML.
    const text = String(data?.choices?.[0]?.message?.content ?? '')
      .replace(/\u0000/g, '').trim().slice(0, AI_MAX_OUTPUT);
    if (!text) throw new Error('provider returned no text');
    db.prepare('INSERT INTO ai_usage(user_id,day,requests) VALUES(?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET requests=requests+1')
      .run(req.user.id, day);
    // Never log the prompt, the key, or the returned text.
    console.info(JSON.stringify({ requestId: req.requestId, event: 'ai_request_completed', userId: req.user.id, inputChars: prompt.length, outputChars: text.length }));
    res.json({ text });
  } catch (error) {
    console.error(JSON.stringify({ requestId: req.requestId, event: 'ai_request_failed', error: error?.message }));
    return bad(res, 'The AI service is unavailable right now. Please try again later.', 502);
  }
}));

// ---------- turfs (public read) ----------
app.get('/api/turfs', wrap((_req, res) =>
  res.json(db.prepare('SELECT * FROM turfs ORDER BY id DESC').all())));

app.get('/api/turfs/:id', wrap((req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return bad(res, 'Invalid turf id');
  const t = db.prepare('SELECT * FROM turfs WHERE id = ?').get(id);
  t ? res.json(t) : bad(res, 'Turf not found', 404);
}));

// Which hours are already taken on a date
app.get('/api/turfs/:id/slots', wrap((req, res) => {
  const id = positiveId(req.params.id);
  const date = req.query.date;
  if (!id || !isDate(date)) return bad(res, 'A valid turf id and date (YYYY-MM-DD) are required');
  expireBkashPayments();
  const rows = db.prepare(
    "SELECT start_min, status FROM bookings WHERE turf_id = ? AND date = ? AND status IN ('pending','confirmed','blocked')"
  ).all(id, date);
  res.json(rows);
}));

// Recent public feedback is tied to completed, server-confirmed bookings.
app.get('/api/reviews', wrap((_req, res) => {
  const rows = db.prepare(
    `SELECT r.id, r.rating, r.comment, r.created_at, t.name AS turf_name,
            CASE WHEN instr(trim(u.name), ' ') > 0 THEN substr(trim(u.name), 1, instr(trim(u.name), ' ') - 1) ELSE trim(u.name) END AS player_name
     FROM reviews r JOIN bookings b ON b.id = r.booking_id
     JOIN turfs t ON t.id = b.turf_id JOIN users u ON u.id = r.user_id
     WHERE b.status = 'confirmed' ORDER BY r.created_at DESC, r.id DESC LIMIT 6`
  ).all();
  res.json(rows.map((review) => ({
    ...review,
    photos: db.prepare('SELECT id, mime_type FROM review_photos WHERE review_id=? ORDER BY id').all(review.id)
      .map((photo) => ({ id: photo.id, url: `/api/reviews/photos/${photo.id}`, mime_type: photo.mime_type })),
  })));
}));

app.get('/api/reviews/eligible', auth, only('client'), wrap((req, res) => {
  const rows = db.prepare(
    `SELECT b.id AS booking_id, b.date, b.start_min, t.name AS turf_name
     FROM bookings b JOIN turfs t ON t.id = b.turf_id
     WHERE b.user_id = ? AND b.status = 'confirmed'
       AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.booking_id = b.id)
     ORDER BY b.date DESC, b.start_min DESC LIMIT 20`
  ).all(req.user.id).filter((booking) => minutesUntilStart(booking.date, booking.start_min) < 0);
  res.json(rows);
}));

app.post('/api/reviews', auth, only('client'), bookingLimiter, validBody(schemas.review), wrap((req, res) => {
  const bookingId = positiveId(req.body.booking_id);
  const rating = Number(req.body.rating);
  const comment = typeof req.body.comment === 'string' ? req.body.comment.trim() : '';
  if (!bookingId || !Number.isInteger(rating) || rating < 1 || rating > 5 || comment.length < 8 || comment.length > 800)
    return bad(res, 'Choose a 1–5 star rating and write 8–800 characters of feedback');
  const booking = db.prepare("SELECT id, date, start_min FROM bookings WHERE id=? AND user_id=? AND status='confirmed'").get(bookingId, req.user.id);
  if (!booking || minutesUntilStart(booking.date, booking.start_min) >= 0) return bad(res, 'Reviews are available after a confirmed match is completed', 403);
  try {
    db.prepare('INSERT INTO reviews(booking_id,user_id,rating,comment) VALUES(?,?,?,?)').run(bookingId, req.user.id, rating, comment);
  } catch (error) {
    if (String(error.code || '').includes('CONSTRAINT')) return bad(res, 'You already reviewed this booking', 409);
    throw error;
  }
  res.status(201).json({ ok: true });
}));

const reviewImageType = (data) => {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (data.length >= 6 && ['GIF87a', 'GIF89a'].includes(data.subarray(0, 6).toString('ascii'))) return 'image/gif';
  if (data.length >= 12 && data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (data.length >= 2 && data.subarray(0, 2).toString('ascii') === 'BM') return 'image/bmp';
  if (data.length >= 4 && (data.subarray(0, 4).equals(Buffer.from([0x49, 0x49, 0x2a, 0x00])) || data.subarray(0, 4).equals(Buffer.from([0x4d, 0x4d, 0x00, 0x2a])))) return 'image/tiff';
  if (data.length >= 12 && data.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = data.subarray(8, 12).toString('ascii');
    if (['avif', 'avis'].includes(brand)) return 'image/avif';
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) return 'image/heic';
  }
  return '';
};

app.post('/api/reviews/:bookingId/photos', auth, only('client'), bookingLimiter,
  express.raw({ type: 'application/octet-stream', limit: '8mb' }), wrap((req, res) => {
    const bookingId = positiveId(req.params.bookingId);
    const data = req.body;
    if (!bookingId || !Buffer.isBuffer(data) || !data.length || data.length > 8 * 1024 * 1024)
      return bad(res, 'Choose an image smaller than 8 MB');
    const mimeType = reviewImageType(data);
    if (!mimeType) return bad(res, 'This file is not a supported image. Use JPEG, PNG, GIF, WebP, AVIF, HEIC, BMP, or TIFF.');
    const review = db.prepare('SELECT r.id FROM reviews r JOIN bookings b ON b.id=r.booking_id WHERE b.id=? AND r.user_id=?').get(bookingId, req.user.id);
    if (!review) return bad(res, 'Post your review before attaching photos', 404);
    db.exec('BEGIN IMMEDIATE');
    try {
      const count = db.prepare('SELECT COUNT(*) AS total FROM review_photos WHERE review_id=?').get(review.id).total;
      if (count >= 3) { db.exec('ROLLBACK'); return bad(res, 'A review can include up to 3 photos', 409); }
      const inserted = db.prepare('INSERT INTO review_photos(review_id,mime_type,image_data) VALUES(?,?,?)').run(review.id, mimeType, data);
      db.exec('COMMIT');
      res.status(201).json({ id: Number(inserted.lastInsertRowid), url: `/api/reviews/photos/${inserted.lastInsertRowid}`, mime_type: mimeType });
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }));

app.get('/api/reviews/photos/:id', wrap((req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return bad(res, 'Not found', 404);
  const photo = db.prepare('SELECT mime_type,image_data FROM review_photos WHERE id=?').get(id);
  if (!photo) return bad(res, 'Not found', 404);
  res.setHeader('Content-Type', photo.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
  // node:sqlite returns BLOB columns as Uint8Array; Express only treats Buffer
  // as raw binary and may JSON-encode a plain Uint8Array instead.
  res.send(Buffer.from(photo.image_data));
}));

app.get('/api/manager/reviews', auth, only('manager'), wrap((_req, res) => {
  const reviews = db.prepare(
    `SELECT r.id, r.rating, r.comment, r.created_at, u.name AS player_name, u.email AS player_email,
            b.date AS match_date, t.name AS turf_name
     FROM reviews r JOIN bookings b ON b.id=r.booking_id
     JOIN users u ON u.id=r.user_id JOIN turfs t ON t.id=b.turf_id
     ORDER BY r.created_at DESC, r.id DESC`
  ).all();
  res.json(reviews.map((review) => ({
    ...review,
    photos: db.prepare('SELECT id, mime_type FROM review_photos WHERE review_id=? ORDER BY id').all(review.id)
      .map((photo) => ({ id: photo.id, url: `/api/reviews/photos/${photo.id}`, mime_type: photo.mime_type })),
  })));
}));

app.delete('/api/manager/reviews/:id', auth, only('manager'), bookingLimiter, wrap((req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return bad(res, 'Invalid review id');
  const deleted = db.prepare('DELETE FROM reviews WHERE id=?').run(id);
  if (!deleted.changes) return bad(res, 'Review not found', 404);
  res.json({ ok: true });
}));

// ---------- turfs (owner write) ----------
const turfFields = (b) => [b.name.trim(), b.location.trim(), Number(b.price_per_hour), (b.description || '').trim(), b.image || '',
  num(b.open_hour, 6), num(b.close_hour, 24), b.bkash_number || '', b.nagad_number || '',
  b.phone || '', b.amenities || '', Number(b.price_afternoon) || null, Number(b.price_night) || null, Number(b.price_midnight) || null, num(b.slot_minutes, 60)];
const turfOk = (b) => b && typeof b.name === 'string' && b.name.trim().length >= 2 && b.name.trim().length <= 80
  && typeof b.location === 'string' && b.location.trim().length >= 2 && b.location.trim().length <= 160
  && (b.description == null || (typeof b.description === 'string' && b.description.length <= 2000))
  && (!b.image || (typeof b.image === 'string' && b.image.length <= 2048 && (/^https:\/\//i.test(b.image) || /^\/(?!\/)/.test(b.image))))
  && Number.isFinite(Number(b.price_per_hour)) && Number(b.price_per_hour) > 0 && Number(b.price_per_hour) <= 1_000_000
  && [b.price_afternoon, b.price_night, b.price_midnight].every((price) => price == null || price === '' || (Number.isFinite(Number(price)) && Number(price) >= 0 && Number(price) <= 1_000_000))
  && (!b.phone || (typeof b.phone === 'string' && PHONE.test(b.phone)))
  && [60, 90].includes(num(b.slot_minutes, 60)) && Number.isInteger(num(b.open_hour, 6)) && Number.isInteger(num(b.close_hour, 24))
  && num(b.open_hour, 6) >= 0 && num(b.open_hour, 6) < num(b.close_hour, 24) && num(b.close_hour, 24) <= 30
  && (!b.amenities || (typeof b.amenities === 'string' && b.amenities.length <= 500));

app.post('/api/turfs', auth, only('owner'), bookingLimiter, validBody(schemas.turf), wrap((req, res) => {
  if (!turfOk(req.body)) return bad(res, 'name, location and price_per_hour required (phone must look like 01XXXXXXXXX)');
  const r = db.prepare(
    'INSERT INTO turfs(owner_id,name,location,price_per_hour,description,image,open_hour,close_hour,bkash_number,nagad_number,phone,amenities,price_afternoon,price_night,price_midnight,slot_minutes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(req.user.id, ...turfFields(req.body));
  res.status(201).json({ id: Number(r.lastInsertRowid) });
}));

app.put('/api/turfs/:id', auth, only('owner'), writeLimiter, validBody(schemas.turf), wrap((req, res) => {
  if (!positiveId(req.params.id) || !ownTurf(req)) return bad(res, 'Turf not found', 404);
  if (!turfOk(req.body)) return bad(res, 'name, location and price_per_hour required (phone must look like 01XXXXXXXXX)');
  db.prepare(
    'UPDATE turfs SET name=?,location=?,price_per_hour=?,description=?,image=?,open_hour=?,close_hour=?,bkash_number=?,nagad_number=?,phone=?,amenities=?,price_afternoon=?,price_night=?,price_midnight=?,slot_minutes=? WHERE id=?'
  ).run(...turfFields(req.body), req.params.id);
  res.json({ ok: true });
}));

app.delete('/api/turfs/:id', auth, only('owner'), writeLimiter, wrap((req, res) => {
  if (!positiveId(req.params.id) || !ownTurf(req)) return bad(res, 'Turf not found', 404);
  if (db.prepare('SELECT 1 FROM bookings WHERE turf_id=? LIMIT 1').get(req.params.id))
    return bad(res, 'A turf with booking history cannot be deleted', 409);
  db.prepare('DELETE FROM turfs WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

// ---------- bookings (client) ----------
app.post('/api/bookings', auth, only('client'), bookingLimiter, validBody(schemas.booking), wrap(async (req, res) => {
  if (!checkHoneypot(req, res)) return;
  if (!(await verifyBot(req.body.turnstile_token, req))) return bad(res, 'Bot check failed. Please try again.', 400);
  const { slots, payment_method, trx_id, coupon_code, format } = req.body;
  const turfId = positiveId(req.body.turf_id);
  const turf = turfId && db.prepare('SELECT * FROM turfs WHERE id = ?').get(turfId);
  if (!turf) return bad(res, 'Turf not found', 404);
  if (!formatUnitPrice(format)) return bad(res, 'Choose a player format: 5-a-side (10 players) or 7-a-side (14 players)');
  if (!Array.isArray(slots) || !slots.length || slots.length > 2) return bad(res, 'Choose 1 or 2 slots per booking');
  if (slots.some((sl) => !sl || typeof sl !== 'object' || Array.isArray(sl) || !isDate(sl.date) || !Number.isInteger(sl.start_min)))
    return bad(res, 'Each slot needs a valid date and start time');
  if (new Set(slots.map((sl) => `${sl.date}:${sl.start_min}`)).size !== slots.length) return bad(res, 'A slot can only be selected once');
  for (const sl of slots) { const err = validSlot(turf, sl.date, sl.start_min); if (err) return bad(res, err); }
  if (!['bkash', 'nagad'].includes(payment_method)) return bad(res, 'Choose bKash or Nagad');
  // Manual TrxID is accepted for bKash only while the secure gateway is not configured.
  if (payment_method === 'bkash' && bkashConfigured()) return bad(res, 'Use the secure bKash checkout');
  if (!paymentNumber(payment_method)) return bad(res, 'This payment method is not configured. Please contact support.', 503);
  if (typeof trx_id !== 'string' || !/^[A-Za-z0-9]{6,20}$/.test(trx_id)) return bad(res, 'Enter a valid transaction ID (TrxID)');
  const trx = trx_id.toUpperCase();
  if (coupon_code != null && (typeof coupon_code !== 'string' || coupon_code.length > 20)) return bad(res, 'Invalid coupon code');
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare('SELECT 1 FROM bookings WHERE payment_method = ? AND trx_id = ?').get(payment_method, trx)) {
      db.exec('ROLLBACK');
      return bad(res, 'This transaction ID was already used', 409);
    }
    const pr = applyCoupon(coupon_code, req.user.id, slotPrices(turf, slots, format));
    if (pr.error) {
      db.exec('ROLLBACK');
      return bad(res, pr.error);
    }
    slots.forEach((sl, i) => insertRow(turf, req.user.id, sl.date, sl.start_min, 'pending', { method: payment_method, trx, coupon: pr.coupon, discount: pr.parts[i], format }));
    db.exec('COMMIT');
    res.status(201).json({ ok: true, slots: slots.length, amount: pr.final });
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
    console.error(JSON.stringify({ requestId: req.requestId, event: 'booking_insert_failed', error: error?.message }));
    bad(res, 'One of the slots was just taken. Please pick again.', 409);
  }
}));

// Preview the price with a coupon before paying
app.post('/api/coupons/check', auth, only('client'), bookingLimiter, validBody(schemas.couponCheck), wrap((req, res) => {
  const { turf_id, slots, coupon_code, format } = req.body;
  const id = positiveId(turf_id);
  const turf = id && db.prepare('SELECT * FROM turfs WHERE id = ?').get(id);
  if (!turf || !Array.isArray(slots) || !slots.length || slots.length > 2) return bad(res, 'Choose 1 or 2 slots per booking');
  if (coupon_code != null && (typeof coupon_code !== 'string' || coupon_code.length > 20)) return bad(res, 'Invalid coupon code');
  if (slots.some((sl) => !sl || typeof sl !== 'object' || Array.isArray(sl) || !isDate(sl.date) || !Number.isInteger(sl.start_min))) return bad(res, 'Invalid slot selection');
  for (const sl of slots) { const err = validSlot(turf, sl.date, sl.start_min); if (err) return bad(res, err); }
  if (!formatUnitPrice(format)) return bad(res, 'Choose a player format: 5-a-side (10 players) or 7-a-side (14 players)');
  const pr = applyCoupon(coupon_code, req.user.id, slotPrices(turf, slots, format));
  if (pr.error) return bad(res, pr.error);
  res.json({ total: pr.total, discount: pr.discount, final: pr.final });
}));

app.post('/api/payments/bkash/create', auth, only('client'), bookingLimiter, validBody(schemas.bkashCreate), wrap(async (req, res) => {
  if (!checkHoneypot(req, res)) return;
  if (!(await verifyBot(req.body.turnstile_token, req))) return bad(res, 'Bot check failed. Please try again.', 400);
  const turfId = positiveId(req.body.turf_id);
  const turf = turfId && db.prepare('SELECT * FROM turfs WHERE id = ?').get(turfId);
  const { slots, format, coupon_code } = req.body;
  if (!turf) return bad(res, 'Turf not found', 404);
  if (!formatUnitPrice(format)) return bad(res, 'Choose a player format: 5v5 or 7v7');
  if (!Array.isArray(slots) || !slots.length || slots.length > 2) return bad(res, 'Choose 1 or 2 slots per booking');
  if (slots.some((sl) => !sl || typeof sl !== 'object' || Array.isArray(sl) || !isDate(sl.date) || !Number.isInteger(sl.start_min))) return bad(res, 'Each slot needs a valid date and start time');
  if (new Set(slots.map((sl) => `${sl.date}:${sl.start_min}`)).size !== slots.length) return bad(res, 'A slot can only be selected once');
  for (const sl of slots) { const error = validSlot(turf, sl.date, sl.start_min); if (error) return bad(res, error); }
  if (coupon_code != null && (typeof coupon_code !== 'string' || coupon_code.length > 20)) return bad(res, 'Invalid coupon code');
  if (!bkashConfigured())
    return bad(res, 'bKash checkout is not configured. Please contact support.', 503);
  let base;
  let callback;
  try {
    base = bkashBaseUrl();
    callback = new URL(process.env.BKASH_CALLBACK_URL);
    if (callback.protocol !== 'https:') throw new Error('bKash callback must use HTTPS');
  } catch (error) { return bad(res, 'bKash checkout configuration is invalid', 503); }

  expireBkashPayments();
  const invoice = randomBytes(10).toString('hex').toUpperCase();
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  let paymentRowId;
  let bookingIds;
  let price;
  db.exec('BEGIN IMMEDIATE');
  try {
    const coupon = applyCoupon(coupon_code, req.user.id, slotPrices(turf, slots, format));
    if (coupon.error) {
      db.exec('ROLLBACK');
      return bad(res, coupon.error);
    }
    price = coupon;
    const result = db.prepare(
      `INSERT INTO bkash_payments(invoice_number,user_id,turf_id,booking_ids,amount,format,status,expires_at)
       VALUES(?,?,?,'[]',?,?, 'creating',?)`
    ).run(invoice, req.user.id, turf.id, coupon.final, format, expiresAt);
    paymentRowId = Number(result.lastInsertRowid);
    bookingIds = slots.map((slot, i) => Number(insertRow(turf, req.user.id, slot.date, slot.start_min, 'pending', {
      method: 'bkash', paymentStatus: 'processing', coupon: coupon.coupon, discount: coupon.parts[i], format,
    }).lastInsertRowid));
    db.prepare('UPDATE bkash_payments SET booking_ids=? WHERE id=?').run(JSON.stringify(bookingIds), paymentRowId);
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
    if (error.code === 'ERR_SQLITE_CONSTRAINT_UNIQUE') return bad(res, 'One of the slots was just taken. Please pick again.', 409);
    throw error;
  }

  try {
    const result = await bkashPaymentCall('/tokenized/checkout/create', {
      mode: '0011', payerReference: String(req.user.id), callbackURL: callback.toString(),
      amount: Number(price.final).toFixed(2), currency: 'BDT', intent: 'sale', merchantInvoiceNumber: invoice,
    });
    const paymentId = String(result.paymentID || '');
    const payUrl = new URL(String(result.bkashURL || ''));
    if (paymentId.length < 6 || paymentId.length > 100 || !/^[A-Za-z0-9_-]+$/.test(paymentId)
      || payUrl.protocol !== 'https:' || payUrl.hostname !== new URL(base).hostname)
      throw new Error('bKash returned an invalid checkout session');
    db.prepare("UPDATE bkash_payments SET payment_id=?,status='pending',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='creating'")
      .run(paymentId, paymentRowId);
    res.status(201).json({ bkashURL: payUrl.toString() });
  } catch (error) {
    console.error(JSON.stringify({ requestId: req.requestId, event: 'bkash_create_failed', error: error?.message }));
    db.exec('BEGIN IMMEDIATE');
    try {
      const cancel = db.prepare("UPDATE bookings SET status='cancelled',payment_status='rejected' WHERE id=? AND status='pending' AND payment_status='processing'");
      bookingIds.forEach((id) => cancel.run(id));
      db.prepare("UPDATE bkash_payments SET status='failed',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='creating'").run(paymentRowId);
      db.exec('COMMIT');
    } catch (dbError) {
      try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
      console.error(JSON.stringify({ requestId: req.requestId, event: 'bkash_create_cleanup_failed', error: dbError?.message }));
    }
    return bad(res, 'Could not start bKash checkout. Please try again.', 502);
  }
}));

const callbackReturn = (status) => {
  const url = new URL('/', CLIENT_ORIGINS[0]);
  url.searchParams.set('bkash', status);
  return url.toString();
};
app.get('/api/payments/bkash/callback', wrap(async (req, res) => {
  const paymentId = String(req.query.paymentID || '');
  const callbackStatus = String(req.query.status || '').toLowerCase();
  if (!/^[A-Za-z0-9_-]{6,100}$/.test(paymentId) || !['success', 'failure', 'cancel', 'cancelled'].includes(callbackStatus))
    return res.redirect(303, callbackReturn('failed'));
  const payment = db.prepare('SELECT * FROM bkash_payments WHERE payment_id=?').get(paymentId);
  if (!payment) return res.redirect(303, callbackReturn('failed'));
  if (payment.status === 'paid') return res.redirect(303, callbackReturn('success'));
  if (payment.status !== 'pending') return res.redirect(303, callbackReturn(payment.status === 'expired' ? 'expired' : 'failed'));

  if (callbackStatus === 'success') {
    try { await bkashPaymentCall('/tokenized/checkout/execute', { paymentID: paymentId }); }
    catch (error) { console.error(JSON.stringify({ requestId: req.requestId, event: 'bkash_execute_failed', error: error?.message })); }
  }
  let verified;
  try {
    verified = await bkashPaymentCall('/tokenized/checkout/payment/status', { paymentID: paymentId });
  } catch (error) {
    console.error(JSON.stringify({ requestId: req.requestId, event: 'bkash_query_failed', error: error?.message }));
    return res.redirect(303, callbackReturn('pending'));
  }
  const paymentIdFrom = String(verified.paymentID || verified.paymentId || '');
  const invoiceFrom = String(verified.merchantInvoiceNumber || '');
  const amountFrom = Number(verified.amount);
  const trxId = String(verified.trxID || verified.trxId || '');
  const completed = String(verified.transactionStatus || '').toLowerCase() === 'completed';
  const metadataMatches = paymentIdFrom === payment.payment_id && invoiceFrom === payment.invoice_number
    && amountFrom === payment.amount && String(verified.currency || '').toUpperCase() === 'BDT'
    && String(verified.intent || '').toLowerCase() === 'sale' && trxId.length > 0;
  if (!completed || !metadataMatches) {
    const pendingStatus = ['initiated', 'pending', 'processing'].includes(String(verified.transactionStatus || '').toLowerCase());
    const terminalFailure = ['failed', 'failure', 'cancel', 'cancelled', 'canceled', 'rejected', 'expired', 'declined']
      .includes(String(verified.transactionStatus || '').toLowerCase());
    if (!pendingStatus && !completed && terminalFailure) {
      const cancelledIds = [];
      db.exec('BEGIN IMMEDIATE');
      try {
        const fresh = db.prepare("SELECT status,booking_ids FROM bkash_payments WHERE id=?").get(payment.id);
        if (fresh?.status === 'pending') {
          const cancel = db.prepare("UPDATE bookings SET status='cancelled',payment_status='rejected' WHERE id=? AND status='pending' AND payment_status='processing'");
          JSON.parse(fresh.booking_ids).forEach((id) => { if (cancel.run(id).changes) cancelledIds.push(id); });
          db.prepare("UPDATE bkash_payments SET status='failed',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'").run(payment.id);
        }
        db.exec('COMMIT');
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
        throw error;
      }
      for (const id of cancelledIds) {
        const booking = db.prepare('SELECT b.date,t.owner_id FROM bookings b JOIN turfs t ON t.id=b.turf_id WHERE b.id=?').get(id);
        if (booking) emitOwner(booking.owner_id, 'booking-cancelled', { id, date: booking.date, status: 'cancelled' });
      }
    }
    if (completed && !metadataMatches) console.error(JSON.stringify({ requestId: req.requestId, event: 'bkash_payment_mismatch' }));
    return res.redirect(303, callbackReturn(pendingStatus || (completed && !metadataMatches) ? 'pending' : 'failed'));
  }

  const bookingRows = JSON.parse(payment.booking_ids).map((id) => db.prepare(
    `SELECT b.id,b.status,b.payment_status,t.owner_id FROM bookings b JOIN turfs t ON t.id=b.turf_id
     WHERE b.id=? AND b.user_id=? AND b.turf_id=?`
  ).get(id, payment.user_id, payment.turf_id));
  if (!bookingRows.length || bookingRows.some((row) => !row || row.status !== 'pending' || row.payment_status !== 'processing'))
    return res.redirect(303, callbackReturn('pending'));
  const events = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    const fresh = db.prepare("SELECT status FROM bkash_payments WHERE id=?").get(payment.id);
    if (fresh?.status === 'paid') {
      db.exec('COMMIT');
      return res.redirect(303, callbackReturn('success'));
    }
    if (fresh?.status !== 'pending') {
      db.exec('ROLLBACK');
      return res.redirect(303, callbackReturn('pending'));
    }
    const update = db.prepare("UPDATE bookings SET status='confirmed',payment_status='paid',trx_id=? WHERE id=? AND status='pending' AND payment_status='processing'");
    const addNotification = db.prepare('INSERT INTO owner_notifications(owner_id,booking_id,message) VALUES(?,?,?)');
    for (const row of bookingRows) {
      if (update.run(trxId, row.id).changes !== 1) throw new Error('A reserved booking changed before payment confirmation');
      const detail = db.prepare(`SELECT b.id,b.date,b.start_min,b.format,b.discount,t.name AS turf_name,t.slot_minutes,
        t.price_per_hour,t.price_afternoon,t.price_night,t.price_midnight,u.name AS client_name
        FROM bookings b JOIN turfs t ON t.id=b.turf_id JOIN users u ON u.id=b.user_id WHERE b.id=?`).get(row.id);
      const amount = slotUnitPrice(detail, detail.start_min, detail.format) - (detail.discount || 0);
      const message = `${detail.client_name} confirmed ${detail.format} booking at ${detail.turf_name}`;
      addNotification.run(row.owner_id, row.id, message);
      events.push({ ownerId: row.owner_id, data: { ...detail, amount, status: 'confirmed', payment_status: 'paid', trx_id: trxId } });
    }
    db.prepare("UPDATE bkash_payments SET status='paid',trx_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'").run(trxId, payment.id);
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
    console.error(JSON.stringify({ requestId: req.requestId, event: 'bkash_confirm_failed', error: error?.message }));
    return res.redirect(303, callbackReturn('pending'));
  }
  for (const event of events) emitOwner(event.ownerId, 'booking-confirmed', event.data);
  res.redirect(303, callbackReturn('success'));
}));

app.get('/api/bookings/mine', auth, only('client'), wrap((req, res) => {
  const rows = db.prepare(
    `SELECT b.*, t.name AS turf_name, t.location AS turf_location, t.price_per_hour, t.slot_minutes FROM bookings b
     JOIN turfs t ON t.id = b.turf_id WHERE b.user_id = ? ORDER BY b.date DESC, b.start_hour DESC`
  ).all(req.user.id);
  const now = turfNow();
  res.json(rows.map((b) => ({
    ...b,
    is_old: minutesUntilStart(b.date, b.start_min ?? b.start_hour * 60, now) < 0,
    can_cancel: b.status === 'pending'
      && b.payment_status !== 'processing'
      && minutesUntilStart(b.date, b.start_min ?? b.start_hour * 60, now) >= CANCEL_CUTOFF_MIN,
  })));
}));

app.delete('/api/bookings/:id', auth, only('client'), writeLimiter, wrap((req, res) => {
  if (!positiveId(req.params.id)) return bad(res, 'Invalid booking id');
  const b = db.prepare('SELECT * FROM bookings WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!b) return bad(res, 'Booking not found', 404);
  if (b.payment_status === 'processing') return bad(res, 'This booking has an active bKash checkout and cannot be deleted yet', 409);
  if (minutesUntilStart(b.date, b.start_min ?? b.start_hour * 60) >= 0)
    return bad(res, 'Only past bookings can be deleted', 409);
  db.prepare('DELETE FROM bookings WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
}));

app.patch('/api/bookings/:id/cancel', auth, only('client'), writeLimiter, validBody(schemas.empty), wrap((req, res) => {
  if (!positiveId(req.params.id)) return bad(res, 'Invalid booking id');
  const b = db.prepare('SELECT * FROM bookings WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!b) return bad(res, 'Booking not found', 404);
  if (b.payment_status === 'processing') return bad(res, 'This booking has an active bKash checkout and cannot be cancelled yet', 409);
  if (b.status === 'confirmed') return bad(res, 'Confirmed bookings cannot be cancelled online. Please contact the turf.', 409);
  if (b.status !== 'pending') return bad(res, 'This booking can no longer be cancelled', 409);
  if (minutesUntilStart(b.date, b.start_min ?? b.start_hour * 60) < CANCEL_CUTOFF_MIN)
    return bad(res, 'Cancellation closes 3 hours before the match starts', 409);
  const updated = db.prepare("UPDATE bookings SET status='cancelled' WHERE id=? AND user_id=? AND status='pending'").run(req.params.id, req.user.id);
  if (updated.changes) {
    const ownerId = db.prepare('SELECT owner_id FROM turfs WHERE id=?').get(b.turf_id)?.owner_id;
    if (ownerId) emitOwner(ownerId, 'booking-cancelled', { id: b.id, date: b.date, status: 'cancelled' });
  }
  res.json({ ok: true });
}));

// ---------- owner dashboard ----------
app.get('/api/owner/bookings', auth, only('owner'), wrap((req, res) =>
  res.json(db.prepare(
    `SELECT b.*, t.name AS turf_name, t.slot_minutes, u.name AS client_name FROM bookings b
     JOIN turfs t ON t.id = b.turf_id JOIN users u ON u.id = b.user_id
     WHERE t.owner_id = ? ORDER BY b.date DESC, b.start_hour DESC`
  ).all(req.user.id).map((b) => ({ ...b, amount: slotUnitPrice(b, b.start_min, b.format) - (b.discount || 0) })))));

// Native EventSource cannot set Authorization headers, so issue a scoped stream ticket.
app.post('/api/owner/events-ticket', auth, only('owner'), writeLimiter, validBody(schemas.empty), wrap((req, res) => {
  const ticket = jwt.sign({ id: req.user.id, scope: 'owner-events', ver: Number(userStore.getById(req.user.id)?.token_version || 0) }, SECRET, {
    expiresIn: '2h', algorithm: 'HS256', issuer: 'nahid-turf', audience: 'nahid-turf-events',
  });
  res.json({ ticket });
}));
app.get('/api/owner/events', streamLimiter, (req, res) => {
  try {
    const claims = jwt.verify(String(req.query.ticket || ''), SECRET, { algorithms: ['HS256'], issuer: 'nahid-turf', audience: 'nahid-turf-events' });
    const account = userStore.getById(claims.id);
    if (claims.scope !== 'owner-events' || !account || (account.is_manager ? 'manager' : account.role) !== 'owner'
      || (Number.isInteger(claims.ver) ? claims.ver : 0) !== Number(account.token_version || 0)) return bad(res, 'Not allowed', 403);
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
    res.flushHeaders?.();
    const id = Number(account.id);
    if (!ownerStreams.has(id)) ownerStreams.set(id, new Set());
    ownerStreams.get(id).add(res);
    res.write('retry: 5000\n\n');
    const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 25000);
    req.on('close', () => {
      clearInterval(heartbeat);
      const streams = ownerStreams.get(id);
      streams?.delete(res);
      if (!streams?.size) ownerStreams.delete(id);
    });
  } catch { bad(res, 'Login required', 401); }
});

app.get('/api/owner/notifications', auth, only('owner'), wrap((req, res) =>
  res.json(db.prepare(
    `SELECT n.id, n.booking_id, n.message, n.is_read, n.created_at, b.date, b.start_min,
            b.format, b.status, u.name AS client_name, t.name AS turf_name,
            t.slot_minutes, t.price_per_hour, t.price_afternoon, t.price_night, t.price_midnight,
            b.discount
     FROM owner_notifications n JOIN bookings b ON b.id = n.booking_id
     JOIN users u ON u.id = b.user_id JOIN turfs t ON t.id = b.turf_id
     WHERE n.owner_id = ? ORDER BY n.id DESC LIMIT 50`
  ).all(req.user.id).map((n) => ({ ...n, amount: slotUnitPrice(n, n.start_min, n.format) - (n.discount || 0) }))
)));

app.patch('/api/owner/notifications/read', auth, only('owner'), writeLimiter, validBody(schemas.empty), wrap((req, res) => {
  db.prepare('UPDATE owner_notifications SET is_read = 1 WHERE owner_id = ? AND is_read = 0').run(req.user.id);
  res.json({ ok: true });
}));

app.patch('/api/owner/bookings/:id', auth, only('owner'), bookingLimiter, validBody(schemas.ownerCancel), wrap((req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return bad(res, 'Invalid booking id');
  if (req.body.status !== 'cancelled') return bad(res, 'Owners can only cancel; payments are approved by the manager');
  const r = db.prepare(
    `UPDATE bookings SET status = 'cancelled', payment_status = CASE WHEN payment_status = 'submitted' THEN 'rejected' ELSE payment_status END
     WHERE id = ? AND status IN ('pending','confirmed') AND payment_status != 'processing'
     AND turf_id IN (SELECT id FROM turfs WHERE owner_id = ?)`
  ).run(id, req.user.id);
  if (!r.changes) return bad(res, 'Booking not found', 404);
  emitOwner(req.user.id, 'booking-cancelled', { id, status: 'cancelled' });
  res.json({ ok: true });
}));

app.post('/api/owner/turfs/:id/block', auth, only('owner'), writeLimiter, validBody(schemas.blockSlot), wrap((req, res) => {
  if (!positiveId(req.params.id)) return bad(res, 'Invalid turf id');
  const turf = ownTurf(req);
  if (!turf) return bad(res, 'Turf not found', 404);
  const { date, start_min } = req.body;
  const err = validSlot(turf, date, start_min);
  if (err) return bad(res, err);
  insertBooking(res, turf, req.user.id, date, start_min, 'blocked');
}));

app.get('/api/owner/summary', auth, only('owner'), wrap((req, res) => {
  const rows = db.prepare(
    `SELECT b.start_min, b.format, b.discount, t.price_per_hour, t.price_afternoon, t.price_night, t.price_midnight
     FROM bookings b JOIN turfs t ON t.id = b.turf_id WHERE t.owner_id = ? AND b.status = 'confirmed'`
  ).all(req.user.id);
  res.json({
    confirmed_bookings: rows.length,
    earnings: rows.reduce((sum, r) => sum + slotUnitPrice(r, r.start_min, r.format) - (r.discount || 0), 0),
  });
}));

const ownerRevenueReport = (ownerId, range) => {
  const ownerFilter = ownerId == null ? '' : 'AND t.owner_id = ?';
  const params = ownerId == null ? [range.start, range.end] : [range.start, range.end, ownerId];
  const rows = db.prepare(
    `SELECT b.date, b.start_min, b.start_hour, b.format, b.discount, b.payment_method, b.status,
            t.price_per_hour, t.price_afternoon, t.price_night, t.price_midnight
     FROM bookings b JOIN turfs t ON t.id = b.turf_id
     WHERE b.date >= ? AND b.date < ? ${ownerFilter}
       AND b.status IN ('confirmed','cancelled')
     ORDER BY b.date, b.start_min, b.id`
  ).all(...params);
  const report = {
    period: range.period,
    value: range.value,
    timezone: 'Asia/Dhaka',
    confirmed_bookings: 0,
    total_revenue: 0,
    formats: { '5v5': { count: 0, revenue: 0 }, '7v7': { count: 0, revenue: 0 } },
    payment_methods: { nagad: { count: 0, revenue: 0 }, bkash: { count: 0, revenue: 0 } },
    cancelled_slots: 0,
  };
  for (const row of rows) {
    if (row.status === 'cancelled') {
      report.cancelled_slots += 1;
      continue;
    }
    const amount = Math.max(0, Math.round((slotUnitPrice(row, row.start_min ?? row.start_hour * 60, row.format) - Number(row.discount || 0)) * 100) / 100);
    report.confirmed_bookings += 1;
    report.total_revenue = Math.round((report.total_revenue + amount) * 100) / 100;
    if (Object.hasOwn(report.formats, row.format)) {
      report.formats[row.format].count += 1;
      report.formats[row.format].revenue = Math.round((report.formats[row.format].revenue + amount) * 100) / 100;
    }
    if (Object.hasOwn(report.payment_methods, row.payment_method)) {
      report.payment_methods[row.payment_method].count += 1;
      report.payment_methods[row.payment_method].revenue = Math.round((report.payment_methods[row.payment_method].revenue + amount) * 100) / 100;
    }
  }
  return report;
};
const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
const ownerRevenueRows = (report) => [
    ['Report', 'Period Type', 'Period', 'Metric', 'Category', 'Count', 'Revenue (BDT)', 'Timezone'],
    ['Turf revenue summary', report.period, report.value, 'Confirmed bookings', 'All', report.confirmed_bookings, report.total_revenue, report.timezone],
    ['Turf revenue summary', report.period, report.value, 'Booking format', '5v5', report.formats['5v5'].count, report.formats['5v5'].revenue, report.timezone],
    ['Turf revenue summary', report.period, report.value, 'Booking format', '7v7', report.formats['7v7'].count, report.formats['7v7'].revenue, report.timezone],
    ['Turf revenue summary', report.period, report.value, 'Payment method', 'Nagad', report.payment_methods.nagad.count, report.payment_methods.nagad.revenue, report.timezone],
    ['Turf revenue summary', report.period, report.value, 'Payment method', 'bKash', report.payment_methods.bkash.count, report.payment_methods.bkash.revenue, report.timezone],
    ['Turf revenue summary', report.period, report.value, 'Cancelled slots', 'All', report.cancelled_slots, '', report.timezone],
  ];
const ownerRevenueCsv = (report) => ownerRevenueRows(report).map((row) => row.map(csvCell).join(',')).join('\r\n');
const xmlCell = (value) => {
  const numeric = typeof value === 'number' && Number.isFinite(value);
  const safe = String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  return `<Cell><Data ss:Type="${numeric ? 'Number' : 'String'}">${safe}</Data></Cell>`;
};
const ownerRevenueExcel = (report) => `<?xml version="1.0" encoding="UTF-8"?>\n`
  + `<?mso-application progid="Excel.Sheet"?>\n`
  + `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">`
  + `<Worksheet ss:Name="Earnings Stats"><Table>${ownerRevenueRows(report).map((row) => `<Row>${row.map(xmlCell).join('')}</Row>`).join('')}</Table></Worksheet></Workbook>`;
const ownerRevenueRequest = (req, res) => {
  const range = ownerRevenueRange(req.query);
  if (!range) return { error: bad(res, 'Use period=daily with date=YYYY-MM-DD, weekly with week=YYYY-Www, or monthly with month=YYYY-MM') };
  return { report: ownerRevenueReport(req.user.id, range) };
};
const managerRevenueRequest = (req, res) => {
  const range = ownerRevenueRange(req.query);
  if (!range) return { error: bad(res, 'Use period=daily with date=YYYY-MM-DD, weekly with week=YYYY-Www, or monthly with month=YYYY-MM') };
  return { report: ownerRevenueReport(null, range) };
};

app.get('/api/owner/revenue-summary', auth, only('owner'), wrap((req, res) => {
  const { report, error } = ownerRevenueRequest(req, res);
  if (error) return;
  res.json(report);
}));

app.get('/api/owner/revenue-summary.csv', auth, only('owner'), wrap((req, res) => {
  const { report, error } = ownerRevenueRequest(req, res);
  if (error) return;
  const filename = `turf-revenue-${report.period}-${report.value}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(`\uFEFF${ownerRevenueCsv(report)}`);
}));

app.get('/api/owner/revenue-summary.xls', auth, only('owner'), wrap((req, res) => {
  const { report, error } = ownerRevenueRequest(req, res);
  if (error) return;
  res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="turf-earnings-${report.period}-${report.value}.xls"`);
  res.send(`\uFEFF${ownerRevenueExcel(report)}`);
}));

app.get('/api/manager/revenue-summary', auth, only('manager'), wrap((req, res) => {
  const { report, error } = managerRevenueRequest(req, res);
  if (error) return;
  res.json(report);
}));

app.get('/api/manager/revenue-summary.xls', auth, only('manager'), wrap((req, res) => {
  const { report, error } = managerRevenueRequest(req, res);
  if (error) return;
  res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="turf-earnings-${report.period}-${report.value}.xls"`);
  res.send(`\uFEFF${ownerRevenueExcel(report)}`);
}));

// ---------- month modes (open / preview / closed) ----------
app.get('/api/turfs/:id/months', wrap((req, res) =>
  positiveId(req.params.id)
    ? res.json(db.prepare('SELECT month, mode FROM turf_months WHERE turf_id = ?').all(Number(req.params.id)))
    : bad(res, 'Invalid turf id')));

app.put('/api/owner/turfs/:id/months', auth, only('owner'), writeLimiter, validBody(schemas.monthMode), wrap((req, res) => {
  if (!positiveId(req.params.id) || !ownTurf(req)) return bad(res, 'Turf not found', 404);
  const { month, mode } = req.body;
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !['open', 'preview', 'closed'].includes(mode))
    return bad(res, 'month (YYYY-MM) and mode (open, preview, closed) required');
  db.prepare('INSERT INTO turf_months(turf_id,month,mode) VALUES(?,?,?) ON CONFLICT(turf_id,month) DO UPDATE SET mode = excluded.mode')
    .run(req.params.id, month, mode);
  res.json({ ok: true });
}));

// ---------- platform payment info + manager (human payment check) ----------
app.get('/api/config', (_req, res) =>
  res.json({
    bkash: paymentNumber('bkash'),
    bkash_checkout: bkashConfigured(),
    nagad: paymentNumber('nagad'),
    rates: FORMAT_RATES,
  }));

// ---------- gallery media (drop files into client/public/media/gallery) ----------
const GALLERY_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/public/media/gallery');
// videos/ = videos + their thumbnails, photos/ = photos only (root kept for compatibility).
const GALLERY_FOLDERS = ['videos', 'photos', 'root'];
const GALLERY_IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.svg']);
const GALLERY_VIDEO_EXT = new Set(['.mp4', '.webm', '.ogv', '.m4v', '.mov']);
const galleryDirFor = (folder) => (folder === 'root' ? GALLERY_DIR : path.join(GALLERY_DIR, folder));
const galleryUrl = (folder, name) => `/api/gallery/file/${folder}/${encodeURIComponent(name)}`;
const galleryFileList = () => {
  const out = [];
  for (const folder of GALLERY_FOLDERS) {
    try {
      for (const entry of fs.readdirSync(galleryDirFor(folder), { withFileTypes: true })) {
        if (entry.isFile() && !entry.name.startsWith('.') && entry.name.toLowerCase() !== 'gallery.json' && !/\.(txt|md)$/i.test(entry.name))
          out.push({ folder, name: entry.name });
      }
    } catch { /* a subfolder may not exist yet */ }
  }
  return out;
};
const galleryManifest = () => {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(GALLERY_DIR, 'gallery.json'), 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
};
const titleFromName = (name) => name.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/\b\w/g, (c) => c.toUpperCase());
const galleryPosterUrl = (value, files) => {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) return '';
  if (/^(https?:\/\/|\/)/i.test(v)) return v;
  const parts = v.split('/');
  if (parts.length === 2 && GALLERY_FOLDERS.includes(parts[0]) && /^[^/\\]+$/.test(parts[1]))
    return galleryUrl(parts[0], parts[1]);
  const found = files.find((f) => f.name === v);
  return found ? galleryUrl(found.folder, found.name) : '';
};
const galleryItems = () => {
  const files = galleryFileList();
  const manifest = galleryManifest();
  const thumbnailRefs = new Set();
  for (const meta of Object.values(manifest)) {
    if (!meta || typeof meta !== 'object') continue;
    for (const key of ['thumbnail', 'thumb', 'poster']) {
      const value = meta[key];
      if (typeof value === 'string' && value.trim() && !/^(https?:\/\/|\/)/i.test(value.trim()))
        thumbnailRefs.add(value.trim());
    }
  }
  const videos = files.filter((f) => GALLERY_VIDEO_EXT.has(path.extname(f.name).toLowerCase()));
  const videoBases = new Set(videos.map((f) => `${f.folder}:${path.parse(f.name).name.toLowerCase()}`));
  const autoPosters = new Map();
  for (const video of videos) {
    const base = path.parse(video.name).name.toLowerCase();
    const image = files.find((f) => f.folder === video.folder
      && GALLERY_IMAGE_EXT.has(path.extname(f.name).toLowerCase())
      && path.parse(f.name).name.toLowerCase() === base);
    if (image) autoPosters.set(`${video.folder}/${video.name}`, image);
  }
  return files.map(({ folder, name }) => {
    const ext = path.extname(name).toLowerCase();
    const isImage = GALLERY_IMAGE_EXT.has(ext), isVideo = GALLERY_VIDEO_EXT.has(ext);
    if (!isImage && !isVideo) return null;
    const base = path.parse(name).name;
    const ref = `${folder}/${name}`;
    if (isImage && (videoBases.has(`${folder}:${base.toLowerCase()}`) || thumbnailRefs.has(ref) || thumbnailRefs.has(name)))
      return null; // thumbnail, not its own item
    const meta = (manifest[ref] && typeof manifest[ref] === 'object' ? manifest[ref] : null)
      || (manifest[name] && typeof manifest[name] === 'object' ? manifest[name] : {});
    const type = isVideo ? 'video' : 'photo';
    const categories = Array.isArray(meta.categories) && meta.categories.length
      ? meta.categories.filter((c) => typeof c === 'string')
      : [isVideo ? 'Videos' : 'Photos'];
    const auto = autoPosters.get(ref);
    const customPoster = galleryPosterUrl(meta.thumbnail || meta.thumb || meta.poster, files);
    return {
      id: ref,
      type,
      src: galleryUrl(folder, name),
      poster: customPoster || (auto ? galleryUrl(auto.folder, auto.name) : '/media/hero-legends.jpg'),
      title: typeof meta.title === 'string' && meta.title.trim() ? meta.title.trim() : titleFromName(base),
      caption: typeof meta.caption === 'string' ? meta.caption : '',
      categories,
      order: Number.isFinite(Number(meta.order)) ? Number(meta.order) : Number.MAX_SAFE_INTEGER,
    };
  }).filter(Boolean)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map(({ order, ...item }) => item);
};
app.get('/api/gallery', wrap((_req, res) => res.json({ items: galleryItems() })));
app.get('/api/gallery/file/:folder/:name', wrap((req, res) => {
  const folder = String(req.params.folder || '');
  const name = String(req.params.name || '');
  if (!GALLERY_FOLDERS.includes(folder) || !/^[^/\\]+$/.test(name) || name.includes('..')
    || !galleryFileList().some((f) => f.folder === folder && f.name === name))
    return bad(res, 'Not found', 404);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(galleryDirFor(folder), name));
}));

// One row per payment (TrxID); a payment can cover several slots
app.get('/api/manager/schedule', auth, only('manager'), wrap((req, res) => {
  const date = String(req.query.date || dhakaDate());
  if (!isDate(date)) return bad(res, 'Choose a valid schedule date (YYYY-MM-DD)');
  const rows = db.prepare(
    `SELECT b.id, b.date, b.start_min, b.status, b.format, b.payment_method, b.trx_id, b.payment_status,
            b.discount, u.name AS client_name, u.phone AS client_phone,
            t.name AS turf_name, t.slot_minutes, t.price_per_hour, t.price_afternoon, t.price_night, t.price_midnight
     FROM bookings b JOIN turfs t ON t.id=b.turf_id JOIN users u ON u.id=b.user_id
     WHERE b.date=? AND b.status IN ('pending','confirmed','blocked')
     ORDER BY b.start_min ASC, t.name COLLATE NOCASE ASC, b.id ASC`
  ).all(date).map((booking) => ({
    ...booking,
    amount: Math.max(0, slotUnitPrice(booking, booking.start_min, booking.format) - (booking.discount || 0)),
  }));
  res.json({ date, bookings: rows });
}));

app.patch('/api/manager/bookings/:id', auth, only('manager'), bookingLimiter, validBody(schemas.managerCancel), wrap((req, res) => {
  const id = positiveId(req.params.id);
  if (!id || req.body.action !== 'cancel') return bad(res, 'A valid booking and cancel action are required');
  const booking = db.prepare(
    `SELECT b.id, b.status, b.payment_status, b.turf_id, t.owner_id FROM bookings b JOIN turfs t ON t.id=b.turf_id WHERE b.id=?`
  ).get(id);
  if (!booking) return bad(res, 'Booking not found', 404);
  if (!['pending', 'confirmed'].includes(booking.status) || booking.payment_status === 'processing')
    return bad(res, 'This booking cannot be cancelled while its payment is being verified or after it is closed', 409);
  const updated = db.prepare(
    `UPDATE bookings SET status='cancelled',
       payment_status=CASE WHEN payment_status='submitted' THEN 'rejected' ELSE payment_status END
     WHERE id=? AND status IN ('pending','confirmed') AND payment_status!='processing'`
  ).run(id);
  if (!updated.changes) return bad(res, 'Booking changed before the cancellation completed. Refresh the schedule.', 409);
  emitOwner(booking.owner_id, 'booking-cancelled', { id, status: 'cancelled' });
  res.json({ ok: true });
}));

app.get('/api/manager/payments', auth, only('manager'), wrap((req, res) => {
  const st = ['submitted', 'paid', 'rejected'].includes(req.query.status) ? req.query.status : 'submitted';
  const rows = db.prepare(
    `SELECT b.date, b.start_min, b.status, b.coupon_code, b.discount, b.payment_method, b.trx_id, b.format, t.name AS turf_name, t.slot_minutes,
            t.price_per_hour, t.price_afternoon, t.price_night, t.price_midnight, u.name AS client_name
     FROM bookings b JOIN turfs t ON t.id = b.turf_id JOIN users u ON u.id = b.user_id
     WHERE b.payment_method IS NOT NULL AND b.payment_status = ? AND (? != 'submitted' OR b.status = 'pending')
     ORDER BY b.id DESC`
  ).all(st, st);
  const groups = new Map();
  for (const r of rows) {
    const k = r.payment_method + ':' + r.trx_id;
    if (!groups.has(k)) groups.set(k, { payment_method: r.payment_method, trx_id: r.trx_id, client_name: r.client_name, coupon: r.coupon_code, amount: 0, slots: [] });
    const g = groups.get(k);
    g.amount += slotUnitPrice(r, r.start_min, r.format) - (r.discount || 0);
    g.slots.push({ turf_name: r.turf_name, date: r.date, start_min: r.start_min, slot_minutes: r.slot_minutes, status: r.status });
  }
  res.json([...groups.values()]);
}));

app.patch('/api/manager/payments', auth, only('manager'), bookingLimiter, validBody(schemas.managerPayment), wrap((req, res) => {
  const { payment_method, trx_id, action } = req.body;
  if (!['bkash', 'nagad'].includes(payment_method) || typeof trx_id !== 'string' || !/^[A-Za-z0-9]{6,20}$/.test(trx_id))
    return bad(res, 'A valid payment method and transaction ID are required');
  if (db.prepare('SELECT 1 FROM users WHERE id = ? AND is_manager = 1').get(req.user.id) == null) return bad(res, 'Not allowed', 403);
  const normalizedTrx = trx_id.toUpperCase();
  const approve = action === 'approve';
  if (!approve && action !== 'reject') return bad(res, 'action must be approve or reject');
  let result;
  db.exec('BEGIN IMMEDIATE');
  try {
    const paymentRows = db.prepare(
      `SELECT b.id, t.owner_id FROM bookings b JOIN turfs t ON t.id = b.turf_id
       WHERE b.payment_method = ? AND b.trx_id = ? AND b.payment_status = 'submitted' AND b.status = 'pending'`
    ).all(payment_method, normalizedTrx);
    const updated = db.prepare(
      "UPDATE bookings SET status = ?, payment_status = ? WHERE payment_method = ? AND trx_id = ? AND payment_status = 'submitted' AND status = 'pending'"
    ).run(approve ? 'confirmed' : 'cancelled', approve ? 'paid' : 'rejected', payment_method, normalizedTrx);
    if (!updated.changes || !approve) {
      result = { slots: updated.changes, events: [], cancelledEvents: approve ? [] : paymentRows.map((row) => ({ ownerId: row.owner_id, data: { id: row.id, status: 'cancelled' } })) };
    } else {
      const addNotification = db.prepare('INSERT INTO owner_notifications(owner_id, booking_id, message) VALUES(?,?,?)');
      const bookingDetails = db.prepare(
        `SELECT b.id, b.date, b.start_min, b.format, b.discount, t.name AS turf_name,
                t.slot_minutes, t.price_per_hour, t.price_afternoon, t.price_night, t.price_midnight, u.name AS client_name
         FROM bookings b JOIN turfs t ON t.id = b.turf_id JOIN users u ON u.id = b.user_id WHERE b.id = ?`
      );
      const events = paymentRows.map((row) => {
        const booking = bookingDetails.get(row.id);
        const amount = slotUnitPrice(booking, booking.start_min, booking.format) - (booking.discount || 0);
        const message = `${booking.client_name} confirmed ${booking.format || 'football'} booking at ${booking.turf_name}`;
        addNotification.run(row.owner_id, row.id, message);
        return { ownerId: row.owner_id, data: { ...booking, amount, status: 'confirmed' } };
      });
      result = { slots: updated.changes, events, cancelledEvents: [] };
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  if (!result.slots) return bad(res, 'Payment not found or already handled', 404);
  for (const event of result.events) emitOwner(event.ownerId, 'booking-confirmed', event.data);
  for (const event of result.cancelledEvents) emitOwner(event.ownerId, 'booking-cancelled', event.data);
  res.json({ ok: true, slots: result.slots });
}));

// ---------- coupons (manager) ----------
app.get('/api/manager/coupons', auth, only('manager'), wrap((_req, res) =>
  res.json(db.prepare(
    `SELECT c.*, (SELECT COUNT(DISTINCT b.payment_method || b.trx_id) FROM bookings b
                  WHERE b.coupon_code = c.code AND b.payment_status IN ('submitted','paid','processing')) AS used
     FROM coupons c ORDER BY c.id DESC`
  ).all())));

app.post('/api/manager/coupons', auth, only('manager'), writeLimiter, validBody(schemas.coupon), wrap((req, res) => {
  const b = req.body;
  const code = String(b.code || '').trim().toUpperCase();
  const value = Number(b.value);
  if (!/^[A-Z0-9]{3,20}$/.test(code)) return bad(res, 'Code must be 3-20 letters or numbers');
  const minTotal = Number(b.min_total || 0);
  const maxUses = b.max_uses === '' || b.max_uses == null ? null : Number(b.max_uses);
  if (!['percent', 'fixed'].includes(b.type) || !Number.isFinite(value) || !(value > 0) || value > 1_000_000 || (b.type === 'percent' && value > 100))
    return bad(res, 'Enter a valid type and value (percent up to 100)');
  if (!Number.isFinite(minTotal) || minTotal < 0 || minTotal > 1_000_000 || (maxUses != null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1_000_000))) return bad(res, 'Enter valid minimum and usage limits');
  if (b.expires && !isDate(b.expires)) return bad(res, 'Expiry must be a valid date');
  try {
    db.prepare('INSERT INTO coupons(code,type,value,min_total,max_uses,expires) VALUES(?,?,?,?,?,?)')
      .run(code, b.type, value, minTotal, maxUses, b.expires || null);
    res.status(201).json({ ok: true });
  } catch { bad(res, 'That code already exists', 409); }
}));

app.patch('/api/manager/coupons/:id', auth, only('manager'), writeLimiter, validBody(schemas.couponActive), wrap((req, res) => {
  const id = positiveId(req.params.id);
  if (!id || typeof req.body.active !== 'boolean' && ![0, 1].includes(req.body.active)) return bad(res, 'Valid coupon id and active flag are required');
  const result = db.prepare('UPDATE coupons SET active = ? WHERE id = ?').run(req.body.active ? 1 : 0, id);
  result.changes ? res.json({ ok: true }) : bad(res, 'Coupon not found', 404);
}));

app.delete('/api/manager/coupons/:id', auth, only('manager'), writeLimiter, wrap((req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return bad(res, 'Valid coupon id is required');
  const result = db.prepare('DELETE FROM coupons WHERE id = ?').run(id);
  result.changes ? res.json({ ok: true }) : bad(res, 'Coupon not found', 404);
}));

// ---------- complaints ----------
// A client sends a complaint straight to the server. The row id is its serial number.
app.post('/api/complaints', auth, bookingLimiter, validBody(schemas.complaint), wrap((req, res) => {
  if (!checkHoneypot(req, res)) return;
  if (typeof req.body.message !== 'string') return bad(res, 'Please write a complaint message');
  const message = req.body.message.trim();
  if (message.length < 5) return bad(res, 'Please write at least 5 characters');
  if (message.length > 1000) return bad(res, 'Please keep your complaint under 1000 characters');
  const u = userStore.getById(req.user.id);
  if (!u) return bad(res, 'Account not found', 404);
  const role = u.is_manager ? 'manager' : u.role;
  const r = db.prepare('INSERT INTO complaints(user_id,name,email,role,message) VALUES(?,?,?,?,?)')
    .run(req.user.id, u.name, u.email, role, message);
  const row = db.prepare('SELECT * FROM complaints WHERE id = ?').get(r.lastInsertRowid);
  const when = whenInTz(row.created_at);
  res.status(201).json({
    ok: true,
    serial: row.id,
    created_at: row.created_at,
    created_date: when.date,
    created_time: when.time,
  });
}));

// Staff read complaints in serial order, each with its date and time.
app.get('/api/complaints', auth, only('manager'), wrap((req, res) => {
  const status = String(req.query.status || 'all');
  if (!['all', 'read', 'unread'].includes(status)) return bad(res, 'status must be all, read, or unread');
  const where = status === 'unread' ? 'WHERE is_read = 0' : status === 'read' ? 'WHERE is_read = 1' : '';
  const rows = db.prepare(
    `SELECT id,name,email,role,message,is_read,created_at,read_at FROM complaints ${where} ORDER BY id ASC`
  ).all();
  res.json(rows.map((r) => {
    const when = whenInTz(r.created_at);
    return { ...r, serial: r.id, created_date: when.date, created_time: when.time };
  }));
}));

app.get('/api/complaints/:id', auth, only('manager'), wrap((req, res) => {
  if (!positiveId(req.params.id)) return bad(res, 'Invalid complaint id');
  const r = db.prepare('SELECT * FROM complaints WHERE id = ?').get(req.params.id);
  if (!r) return bad(res, 'Complaint not found', 404);
  const when = whenInTz(r.created_at);
  res.json({ ...r, serial: r.id, created_date: when.date, created_time: when.time });
}));

app.patch('/api/complaints/:id/read', auth, only('manager'), writeLimiter, validBody(schemas.empty), wrap((req, res) => {
  if (!positiveId(req.params.id)) return bad(res, 'Invalid complaint id');
  const r = db.prepare(
    'UPDATE complaints SET is_read = 1, read_at = COALESCE(read_at, CURRENT_TIMESTAMP) WHERE id = ?'
  ).run(req.params.id);
  r.changes ? res.json({ ok: true }) : bad(res, 'Complaint not found', 404);
}));

// ---------- staff user directory ----------
// Every account in the database, oldest first. The password hash is never sent.
app.get('/api/users', auth, only('manager'), wrap((_req, res) => {
  const rows = userStore.all();
  res.json({ count: rows.length, users: rows.map((u) => userStore.full(u)) });
}));

// ---------- staff user lookup ----------
// Paste the display name (the site's "username") and get the full record.
app.get('/api/users/lookup', auth, only('manager'), wrap((req, res) => {
  const q = String(req.query.username ?? req.query.name ?? '').trim();
  if (q.length < 2 || q.length > 80) return bad(res, 'Username search must be 2 to 80 characters');
  const rows = userStore.findByName(q);
  res.json({ query: q, count: rows.length, users: rows.map((u) => userStore.full(u)) });
}));

// Create the manager account from .env on startup
if (isProduction && (!process.env.MANAGER_EMAIL || !process.env.MANAGER_PASSWORD))
  throw new Error('Production requires a manager account configured through MANAGER_EMAIL and MANAGER_PASSWORD');
if ((process.env.MANAGER_EMAIL && !EMAIL_RE.test(process.env.MANAGER_EMAIL))
  || (process.env.MANAGER_PASSWORD && passwordProblem(process.env.MANAGER_PASSWORD)))
  throw new Error('MANAGER_EMAIL or MANAGER_PASSWORD does not meet the server validation requirements');
if (process.env.MANAGER_EMAIL && process.env.MANAGER_PASSWORD) {
  const email = process.env.MANAGER_EMAIL.toLowerCase();
  const manager = userStore.getByEmail(email);
  if (!manager)
    userStore.create({
      name: 'Manager',
      email,
      passwordHash: bcrypt.hashSync(process.env.MANAGER_PASSWORD, 12),
      role: 'owner',
      isManager: 1,
    });
  else if (manager.is_manager) {
    let rounds = 0;
    try { rounds = bcrypt.getRounds(manager.password_hash); } catch { rounds = 0; }
    if (rounds < 12) {
      // Upgrade old manager accounts created before the cost was raised.
      db.prepare('UPDATE users SET password_hash=? WHERE id=?')
        .run(bcrypt.hashSync(process.env.MANAGER_PASSWORD, 12), manager.id);
      console.info(JSON.stringify({ event: 'manager_hash_upgraded' }));
    }
  }
}

// Serve the built web client from the same server (and support SPA routes).
const clientIndex = path.join(CLIENT_DIST, 'index.html');
if (fs.existsSync(clientIndex)) {
  app.use(express.static(CLIENT_DIST, {
    maxAge: '1d',
    setHeaders(res, file) {
      if (path.basename(file) === 'index.html') res.setHeader('Cache-Control', 'no-cache');
      else if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(clientIndex);
  });
}

app.use('/api', (_req, res) => bad(res, 'API endpoint not found', 404));
app.use((error, req, res, _next) => {
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
  console.error(JSON.stringify({ requestId: req.requestId, event: 'request_error', status, error: error?.message }));
  if (res.headersSent) return;
  res.status(status).json({ error: status === 413 ? 'Request body is too large' : status === 400 ? 'Invalid request body' : 'Server error' });
});

const expiryTimer = setInterval(() => {
  try { expireBkashPayments(); }
  catch (error) { console.error(JSON.stringify({ event: 'bkash_expiry_cleanup_failed', error: error?.message })); }
}, 60_000);
expiryTimer.unref();
const port = Number(process.env.PORT || 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a valid TCP port');
const server = app.listen(port, () => console.info(JSON.stringify({ event: 'server_started', port, environment: process.env.NODE_ENV || 'development' })));
const shutdown = () => {
  clearInterval(expiryTimer);
  for (const streams of ownerStreams.values()) for (const stream of streams) stream.end();
  ownerStreams.clear();
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
