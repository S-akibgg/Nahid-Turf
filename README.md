# Turf Booking – Step 1: Backend

Needs Node 22.13+ (uses the built-in `node:sqlite`, so no native database install).

```
cd server
cp .env.example .env      # then edit JWT_SECRET
npm install
npm run dev               # http://localhost:4000
```

## Quick test
```
curl -X POST localhost:4000/api/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Sample Client","email":"client@example.com","phone":"01712345678","password":"LocalPass1!"}'
```
Public registration creates client accounts only. Create a manager account through the server environment; do not register privileged roles through the public API.

## Endpoints
- Auth: `POST /api/auth/register`, `POST /api/auth/login`
- Public: `GET /api/turfs`, `GET /api/turfs/:id`, `GET /api/turfs/:id/slots?date=YYYY-MM-DD`
- Client: `POST /api/bookings` (Nagad manual verification), `POST /api/payments/bkash/create`, `GET /api/payments/bkash/callback`, `GET /api/bookings/mine`, `PATCH /api/bookings/:id/cancel`
- Owner: `POST/PUT/DELETE /api/turfs`, `GET /api/owner/bookings`, `PATCH /api/owner/bookings/:id` (confirmed/cancelled), `POST /api/owner/turfs/:id/block`, `GET /api/owner/summary`

## bKash Tokenized Checkout

Copy `server/.env.example` to `server/.env` for local setup and fill in the credentials supplied by bKash. Keep the App Secret, username, password, JWT secret, and Turnstile secret in the server environment only. The client site key belongs in `client/.env` as `VITE_TURNSTILE_SITE_KEY`; it is public and must match `TURNSTILE_SITE_KEY` on the server.

Use the bKash sandbox base URL for sandbox credentials. Set `BKASH_CALLBACK_URL` to the public HTTPS URL ending in `/api/payments/bkash/callback`, and register that URL with bKash. Production boot requires HTTPS client origin, Turnstile credentials, bKash credentials, and manager credentials.

The browser sends only the turf, slot selection, format, and optional coupon. The server prices the slots, holds them for 15 minutes, creates the bKash checkout, then executes and queries payment status after callback. It confirms slots only when payment status, invoice, payment ID, amount, currency, and intent match the stored order. Pending slots are released automatically after expiry. bKash credentials and amount are never sent to the client.

The checkout uses bKash's documented grant token → create payment → execute payment → query payment flow. See the [bKash checkout process](https://developer.bka.sh/docs/checkout-url-process-overview) and API references for [grant token](https://developer.bka.sh/docs/grant-token-1), [create payment](https://developer.bka.sh/docs/create-payment-2), [execute payment](https://developer.bka.sh/docs/execute-payment-2), and [query payment](https://developer.bka.sh/docs/query-payment-1).

