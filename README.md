# Tagback — Lost & Found Board

A self-contained lost-and-found board for a school, college, or housing colony. No server, no account, no installation. Open `index.html` in a browser and it works.

---

## Files

| File | Purpose |
|---|---|
| `index.html` | Home page. Shows the hero, the three newest live items, and a wall of thank-you notes from returned items. |
| `board.html` | The board itself. Search, filter, post, claim, and manage items. |
| `help.html` | "Still missing?" guidance. Category-specific tips, linked from stale lost posts. |
| `app.js` | All application logic. Data layer, rendering, modals, matching, compression. No dependencies. |
| `style.css` | All styles. Design tokens at the top; dark theme at the bottom. |
| `logo.svg` | The tag icon used in the browser tab and the header. |

---

## How it works

### Posting an item
Anyone can post a lost or found item. They fill in the item name, category, when and where, a description, their name or initials, and a 4-digit PIN. The PIN is hashed with SHA-256 before storage — the plain text never persists. An optional photo is resized to 400 px wide and compressed to JPEG at 0.7 quality before being stored as a base64 string.

### Location
The location field is a free-text string. The convention used by the sample items is:

```
Place, Building/School, City, State, Country
```

The location filter dropdown on the board splits every stored location on commas and builds a deduplicated list of all segments. This lets someone filter by just `Mumbai`, just `Maharashtra`, or just `India` without any separate fields.

### Matching
When an item is posted the board scores every item of the opposite status against it. Scoring uses keyword overlap between the name and description (stop words removed, synonyms normalised, one-character typo tolerance), plus a bonus for a matching category. Items with a score of 3 or above and at least one shared keyword are shown as possible matches. Scores of 5+ are "Likely match" and 8+ are "Strong match".

### Claiming
A claimant sends a private message: their name, a verification detail, and a suggested pickup place. If the poster set a verification question, the claimant must answer it. The poster reads messages after entering their PIN.

### Returning
When the poster marks an item returned, they are prompted for a short thank-you note. The note is stored on the item and appears in two places: on the returned card on the board, and on the "Made it home" wall on the home page. The note field uses a handwriting font (Caveat) to visually separate human text from the app chrome.

### Data storage
Everything lives in `localStorage` under the key `lostfound.board.v1`. Nothing is sent anywhere. The board and the home page read the same key, so they always show the same data.

The practical storage limit is around 5 MB in most browsers. Photos are the main cost. If storage fills up, the app shows a toast asking the poster to remove the photo.

---

## Configuration

All the values worth changing are near the top of `app.js`.

```js
const STORE_KEY = 'lostfound.board.v1';   // change this to namespace separate boards
const CATEGORIES = [ ... ];               // edit to match what your community loses
const NO_REPLY_HOURS = 24;                // how long before a lost post gets the "see next steps" nudge
// stale() — lost items older than 60 days move to the Archived tab automatically
```

To brand the board for a specific place, edit the `<title>` tags in all three HTML files and update the hero copy in `index.html`.

The location `datalist` in `board.html` gives autocomplete suggestions in the posting form. Replace the options with the real places in your building or campus.

---

## Sample items

The board opens empty. A **Load example items** button appears on the empty board state. It loads 13 semi-realistic items — lost calculators, found keys, missing ID cards, a returned backpack — with locations spread across Indian cities and institutions. Three already have thank-you notes so the home page wall is populated immediately.

Sample items store their PIN in plain text (`pin` field, no hash) so the board can display a **Demo PIN** label on each card. Real user posts always hash the PIN, so the label never appears on those.

To add your own seeds, edit `makeSampleItems()` in `app.js`. Each object needs at minimum: `id` (use `uid()`), `status` (`'lost'` or `'found'`), `name`, `category`, `location`, `datetime`, `desc`, `alias`, `pin`, `pinHash: null`, `returned: false`, `claims: []`, `created`.

---

## Backup and restore

The footer of `board.html` has **Export backup** and **Import backup** links. Export downloads `lost-found-backup.json`. Import merges items from the file, skipping any whose `id` already exists on the board.

**Clear all data** in the same footer wipes `localStorage` entirely and resets to the empty board.

---

## Dark theme

The Theme button in the header toggles between light and dark. The choice is saved to `localStorage` under `lfb.theme` and applied before first paint to avoid a flash.

---

## Browser support

The app uses `localStorage`, `crypto.subtle`, `navigator.geolocation`, `canvas`, `FileReader`, and `URL`. All are available in every browser released after 2017. No polyfills are included.

---

## Deployment

Because there is no backend, deployment is a file copy.

**GitHub Pages** — push the folder to a repository, enable Pages from the root of the main branch.

**Any static host** — upload the six files as-is. No build step, no `node_modules`, no config file needed.

**Local network** — run any static file server from the folder. With Python: `python -m http.server 8080`. Open `http://localhost:8080` in a browser. Each device that opens the same URL gets its own separate `localStorage`, so a shared board needs a real host.

---

## Limitations

- Data is per-browser. Two people on different devices do not share a board unless you host the files on a shared server and add a real backend.
- Photos stored as base64 in `localStorage` count toward the ~5 MB limit quickly. The app compresses them, but a board with many photos will eventually fill up.
- There is no authentication beyond the 4-digit PIN. The PIN is hashed, but a 4-digit PIN is a weak secret. This is appropriate for a low-stakes community board, not for sensitive items.
- The matching algorithm is keyword-based and works well for specific item names. Very short or generic descriptions ("black bag") will not match reliably.
