# Client finder

A phone web app for finding restaurants, bars and other food businesses by zone or street, and logging sales visits.

- `core.js`: zone search, chain filter, stats, backup merge. Test with `node --test`.
- `list.js`: reads a client list from Excel, CSV or text. Tested by `node --test` too.
- `app.js`: the app. Products, stops per day, towns, business types and monthly limits are at the top.
- No build step and no server. Any HTTPS static host works.

## Uploading a client list
Places, **Upload list** takes an .xlsx, .csv or .txt file, or pasted text. Columns: Name, Address, City, Status, Date, Notes, Contact, Phone (only Name is needed; other columns are added to the notes). Sheets, side-by-side columns or headings named "Visited", "Current clients" and "Lost clients" also set the status. Each place is matched with one Google text search and checked by you before saving. Places Google does not know are saved without a pin. Uploading the same file again adds nothing twice.

## Suggestions
`suggest` in `core.js` offers up to three plans: go back to leads, continue a zone, or try a new area. Follow-up days, when to give up and the target kind of place are in `RULES`; new areas are in `AREAS` in `app.js`. It uses plain rules and the logged visits, no AI service.

## Google setup (once)
1. In Google Cloud, create a project and turn on billing.
2. Enable **Maps JavaScript API** and **Places API (New)**.
3. Create an API key. Restrict it to those two APIs and to your site's address (`https://your-site/*`).
4. Under Quotas, set a daily limit on Places requests, and add a budget alert. The limits inside the app count only that phone; the quota is the real stop.
5. Open the app, paste the key, then use Chrome's menu, **Add to Home screen**.

## Syncing (optional)
1. Create a Firebase project on the free Spark plan, separate from the Google Maps project.
2. Turn on Google sign-in under Authentication, and add the site's address under Authorized domains.
3. Create a Firestore database and publish `firestore.rules`.
4. Register a web app and put its settings in `firebase-config.js`. They are public by design; the rules protect the data.

Each place, zone and plan is one document under `users/{uid}/items`. Devices merge visit by visit; for the same visit or contact the latest edit wins.

## Where the data is
Visits, contacts, notes and zones are saved in the browser, and in Firestore when signed in. Without syncing, clearing the site data deletes them, so save a backup from Progress. The Google Maps key is never in the code, a backup or the sync.

Google place IDs are kept; coordinates are dropped after 30 days and never synced; names and addresses are fetched again each time.
