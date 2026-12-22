# Client finder

A phone web app for finding restaurants, bars and other food businesses by zone or street, and logging sales visits.

- `core.js`: zone search, chain filter, stats, backup merge. Test with `node --test`.
- `app.js`: the app. Products, stops per day, towns, business types and monthly limits are at the top.
- No build step and no server. Any HTTPS static host works.

## Google setup (once)
1. In Google Cloud, create a project and turn on billing.
2. Enable **Maps JavaScript API** and **Places API (New)**.
3. Create an API key. Restrict it to those two APIs and to your site's address (`https://your-site/*`).
4. Under Quotas, set a daily limit on Places requests, and add a budget alert. The limits inside the app count only that phone; the quota is the real stop.
5. Open the app, paste the key, then use Chrome's menu, **Add to Home screen**.

## Where the data is
Visits, contacts, notes and zones are saved in the browser on the phone. Clearing Chrome's site data deletes them, so save a backup regularly from Progress. The key is never in the code or in a backup.

Google place IDs are kept; coordinates are dropped after 30 days; names and addresses are fetched again each time.
