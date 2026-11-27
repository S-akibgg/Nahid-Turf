# Turf Booking Production Launch Checklist

## Security and payment integrity

- [ ] Set `NODE_ENV=production`, use a unique 64-character random `JWT_SECRET`, and configure `MANAGER_EMAIL` / `MANAGER_PASSWORD` with a unique strong password. Rotate any credentials that have ever been committed, pasted into chat, or used outside a secret manager.
- [ ] Keep `server/.env` out of source control and deployment artifacts. Provide server secrets through the hosting secret store. `client/.env` may contain only the public `VITE_TURNSTILE_SITE_KEY`; never put bKash credentials or the Turnstile secret in client variables.
- [ ] Set exact HTTPS origins in `CLIENT_URL`, and build the frontend with the matching Turnstile site key. Set the matching Turnstile secret on the server. The server fails closed if Turnstile verification is unavailable.
- [ ] Use bKash sandbox credentials and `https://tokenized.sandbox.bka.sh/v1.2.0-beta` in staging. In production use the base URL and credentials issued by bKash. Register the exact public HTTPS `BKASH_CALLBACK_URL` with bKash and verify its route reaches this server.
- [ ] Complete bKash merchant onboarding and test success, cancel, decline, duplicate callback, delayed callback, and provider-timeout cases. Confirm the server checks payment ID, invoice, exact amount, BDT currency, `sale` intent, and `Completed` status before confirming a booking.
- [ ] The backend validates roles from the current user row, uses short-lived HS256 JWTs, parameterized SQL, Helmet headers, allowlisted CORS, JSON size limits, request IDs, and generic client errors. Public login/registration, booking actions, and the API have 429 rate limits; auth and booking flows also use Turnstile and honeypot checks.
- [ ] bKash checkout holds slots for 15 minutes. Check the expiry and failed-payment path operationally, and document the support process for a customer charged by bKash while the server could not verify the callback. Do not manually mark those payments paid without reconciling with bKash.

## Database and availability

- [ ] Run the app on Node 22.13 or newer. Set `DB_FILE` to a durable writable volume; the default relative path is suitable only when the process always starts from the server directory.
- [ ] SQLite uses WAL, a 5-second busy timeout, foreign keys, and a partial unique index preventing duplicate active turf/date/minute slots. Booking creation uses `BEGIN IMMEDIATE`. Keep production on one server process with a persistent local disk while using SQLite.
- [ ] Configure automated SQLite backups that include a consistent WAL checkpoint/snapshot, encrypt backups, retain off-host copies, and perform a restore rehearsal before launch. Monitor disk space, database growth, and WAL growth.
- [ ] Current rate-limit counters, owner SSE fan-out, and the SQLite connection are process-local. Before running multiple app instances or expecting substantial concurrent write traffic, migrate to managed PostgreSQL, use a shared Redis-backed rate-limit store, and publish owner events through shared pub/sub. Do not horizontally scale this SQLite deployment as-is.
- [ ] Set `TRUST_PROXY_HOPS` only to the exact number of trusted reverse proxies. Confirm the edge proxy overwrites forwarded-IP headers, terminates TLS, enforces request timeouts, and limits connection/body sizes.

## Deployment and operations

- [ ] Configure HTTPS and HSTS at the edge, correct `CLIENT_URL`, `TIMEZONE`, `PORT`, bKash values, and payment destinations. Never use sandbox bKash credentials or URLs for live payments.
- [ ] Run the built client behind the API or a CDN. Hashed `/assets` files receive immutable one-year caching; HTML and API responses are not cached. Confirm media/font/CDN origins are compatible with the Content Security Policy.
- [ ] Run under a process manager/container orchestrator with restart policy, graceful SIGTERM shutdown, memory/CPU limits, and alerting. Centralize JSON request/error logs using `requestId`; redact authorization headers, tokens, passwords, payment payloads, and PII from edge logs.
- [ ] Set alerts for HTTP 5xx/429 rates, slow requests, database write/lock errors, bKash create/execute/query failures, expired holds, failed callback confirmations, and disk/backup failures.
- [ ] Use a monitored payment reconciliation process: compare paid bKash transactions with confirmed bookings and resolve any mismatch with merchant records. Define refunds and chargeback handling before taking live payments.

## Release verification

- [ ] In staging, verify client/owner/manager authorization for every route, invalid and oversized inputs, expired JWTs, wrong CORS origins, rate-limit 429 responses, Turnstile failures, and generic API error responses.
- [ ] Test two simultaneous attempts for the same slot, two slots in one checkout, repeated transaction IDs, coupon limits under concurrency, duplicate bKash callbacks, and a callback arriving after hold expiry.
- [ ] Manually check responsive behavior and keyboard/screen-reader flows on current desktop Chrome/Firefox/Safari and iOS/Android browsers, including the bKash redirect and return flow.
- [ ] The client build currently reports a large Three.js chunk (>500 kB). Consider lazy-loading the 3D intro before launch or accept its effect on first-load time after testing on mobile networks.
- [ ] Run dependency audit and build in CI for every release. The bKash callback cannot be proven end-to-end until real sandbox credentials, a public HTTPS callback, and bKash test-wallet access are configured.
