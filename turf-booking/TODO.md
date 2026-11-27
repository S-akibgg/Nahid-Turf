# TODO — before going live

## Must do
- [ ] `server/.env` → replace `JWT_SECRET=change-me-to-a-long-random-string` with a long random string
- [ ] `server/.env` → confirm `PAY_BKASH` / `PAY_NAGAD` are the real numbers (they drive the payment instructions AND the footer phone/WhatsApp)
- [ ] Footer: put the real email + social page URLs in `client/src/Footer.jsx` (top `TURF` / `SOCIAL` block)
- [ ] Rebuild before deploy: `cd client && npm run build`

## When the pages exist
- [ ] Quick links in footer → replace `href="#"` (Rates & Membership, Tournaments & Corporate Events, Facility Gallery, Turf Rules & Footwear)
- [ ] Legal links in footer → real Privacy / Terms / Rain & Cancellation pages
- [ ] Social icons → real profiles (currently demo `@nahidturf.arena` handles)

## Nice to have
- [ ] Add phone/email to the turf DB record (Owner "Add a turf" has the fields; edit form comes later)
- [ ] Turf edit UI for owners (API `PUT /api/turfs/:id` exists, no frontend form yet)
- [ ] Root `README.md` and `turf-booking/README.md` are duplicates — keep one
- [ ] 3D ball chunk is ~667 kB minified — already lazy-loaded, optionally split further
