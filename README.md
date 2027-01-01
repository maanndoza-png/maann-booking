# maann-booking

## Lighthouse and affiliates

- Share `landing.html?ref=CODE` or `admin.html?ref=CODE`. The code (`ref.js`) is kept 90 days, first code wins, and is saved with the host sign-up or the SlamBook order.
- `supabase/lighthouse.sql` queues `user.signed_up` for new hosts and `payment.received` for approved unlocks (amount entered on approval) and SlamBook orders whose `status` is set to `paid`. A job signs and sends them every 5 minutes. Guests' bookings are never sent.
- The signing key lives only in Supabase Vault as `lighthouse_signing_key`. The app id in Lighthouse is `booking`.
- See what is waiting or failing: `select id, sent_at, attempts, last_error from app_private.lighthouse_outbox order by created_at desc;`
- `supabase/functions/slambook-order` is the source of that Edge Function. Run the SQL before deploying it, with JWT verification off.

## Eastwood meetup RSVP (Jan 9, 2027)

- `eastwood.html` is the page. `supabase/functions/meetup-rsvp` saves each RSVP in `public.meetup_rsvps` and emails it. Deploy it with JWT verification off.
- The group chat link is `CHAT_URL` in that function. Change it there and redeploy the function; the page needs no change.
- 15 confirmed seats (`CAP`), then the waitlist. `meetup_rsvp_join` in the database enforces it. While anyone waits, a freed seat is not given to newcomers: set that person's `status` to `confirmed` by hand.
