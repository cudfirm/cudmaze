# Legacy CUDMAZE (archived, not part of the live app)

These are the original single-page Lagos-marketplace files, kept for reference while the new platform is built:
the old `index.html` (catalogue markup, How-it-works / Delivery / Terms copy), `js/market.js` (WhatsApp checkout logic),
`js/script.js`, `css/styles.css`, and the old username/password pages.

- The original product catalogue has already been migrated into the database (`migrations/0003_import_catalogue.sql`).
- The old `/api/register`, `/api/login`, `/api/cart` endpoints no longer exist, so this page's sign-in/cart-sync will not work.
- Delete this folder whenever you no longer need it. Nothing in the new app depends on it.
