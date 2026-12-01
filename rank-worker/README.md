# rank-worker — local Google Maps rank checker

Part of the Cybersenda **SEO Researcher**. It runs *real* Google Maps searches
from a grid of points around a business and records where the business ranks
in the organic results, plus the businesses ahead of it. It exists because the
Google Places API gets local rank and nearest competitors wrong (see
`scratch/compare-serper-*.html`).

Roles of the three sources:

| Source | Used for |
| --- | --- |
| **rank-worker** (this) | Ranks and competitors — the primary source |
| Serper (`agent/src/seo/serper.ts`) | Automatic fallback when the worker is blocked, down or errors |
| Places API | Profile details only (photos, hours, reviews, website) |

The **CID** (Google's numeric customer id) links the three: the worker reads it
from each listing's place link, Serper returns it as `cid`, and Places returns
it in `mapsUri` (`?cid=`).

Phase A (this folder today) is a standalone CLI. Phase B (worker mode) is
planned at the end of this file.

---

## Setup on a fresh Windows machine

1. **Install Node.js 22.12 or newer** (LTS) from <https://nodejs.org>
   (tick "Add to PATH"). Check in PowerShell:

   ```powershell
   node -v
   ```

2. **Get the repo** (or copy just the `rank-worker` folder) and install:

   ```powershell
   cd D:\whatsappcrm\rank-worker
   ```

   ```powershell
   npm install
   ```

3. **Download Playwright's Chromium** (about 150 MB, once per machine/version):

   ```powershell
   npx playwright install chromium
   ```

4. **Build and test** (tests make no Google calls):

   ```powershell
   npm run build
   ```

   ```powershell
   npm test
   ```

Nothing else is needed: no Google account, no API key, no proxy.

## Usage

```powershell
node dist/cli.js --keyword "massage spa" --lat 11.2682673 --lng 75.7786584 --target-cid 9572544303205532181 --target-name "Lavish Wellness Spa & Salon" --slug lavish-wellness-spa-salon
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--keyword` | (required) | What a customer would type into Maps |
| `--lat`, `--lng` | (required) | Grid centre — normally the business's pin |
| `--grid` | `3` | Grid size (odd, 1–9): 3 → 9 searches |
| `--km` | `1.5` | Distance between grid points |
| `--zoom` | `13` | Map zoom used for every search (same as the Serper comparisons) |
| `--target-cid` | – | Decimal CID of the business (preferred: exact) |
| `--target-name` | – | Exact business name, used only when no CID is given |
| `--device` | `desktop` | `desktop` or `mobile` (see "Selectors" — desktop is recommended) |
| `--mode` | `typed` | `typed`: open the map at the point, type the keyword in the search box. `url`: load `/maps/search/<kw>/@lat,lng,zoomz` directly |
| `--headed` | off | Show the browser window (for watching / debugging) |
| `--slug` | from name | Output file name part |
| `--out` | `../scratch` | Output folder (falls back to `./out` when there is no `../scratch`) |

Other commands:

```powershell
node dist/cli.js --status
```

prints today's search count, how many are left and any active cooldown.

```powershell
node scripts/compare-serper.mjs ..\scratch\rankworker-lavish-wellness-spa-salon.json ..\scratch\compare-serper-lavish-wellness-spa-salon.json
```

compares a worker run with an earlier Serper comparison of the same grid
points: per-cell ranks side by side, same rank, within ±1, found by only one,
mean rank gap and top-3 overlap. It writes
`compare-rankworker-vs-serper-<slug>.json` next to the worker file.

### Output

`<out>/rankworker-<slug>.json` and `.html`. The JSON uses the same per-cell
fields as `compare-serper-*.json` (`row`, `col`, `lat`, `lng`, `mapsRank`,
`mapsTop`, `ads`) so the existing comparison code can read it, plus:

- `status` per cell: `ok`, `blocked`, `parse_error` or `skipped`
- `listings`: every listing read, in order — `rank` (null for ads), `name`,
  `cid`, `placeId`, `href`, `rating`, `reviews`, `sponsored`
- run-level `status` (`ok`, `partial`, `blocked`, `cooldown`, `daily_cap`),
  `startedAt`, `finishedAt`, `durationS`, `searches`, and a `summary`
  (found, in top 3, average rank, parse errors, blocked, skipped)

`mapsTop` holds Places ids (`ChIJ…`, read from the link's `!19s` part) so it
lines up with Serper's `mapsTop`; when a link has no place id it falls back to
`cid:<cid>`.

Exit codes: `0` done (check `status` for partial runs), `1` bad arguments,
`2` blocked by Google, `3` refused to start (cooldown or daily cap).

## Validation status (2026-12-01): **not yet usable for grid ranks from a home connection**

First live run: Lavish Wellness Spa & Salon, "massage spa", 3×3, 1.5 km,
zoom 13, desktop, from the laptop on home broadband. It ran cleanly: 9
searches in 301 s, no blocks, no parse errors, 20 organic listings plus 2 ads
in every cell. **But every cell returned the same list**, centred about 5 km
east of the grid. Google ranked around where it thinks the *searcher* is (the
home IP), not around the map view:

```
Worker (url mode)    Serper (z13)
 20+ 20+ 20+          7   9   9
 20+ 20+ 20+          8  11 20+
 20+ 20+ 20+         13 20+ 20+
same rank 0/9 · within ±1 0/9 · top-3 overlap 0/3
```

Lavish *is* in the results list, but only after those first 20 east-side
listings. These all left the top 20 unchanged at cell (0,0):

- typing the search after opening the map at the point (`--mode typed`)
- the browser geolocation set to the point ("Your Location" is on)
- ticking "Update results when map moves"
- the `uule` searcher-location parameter

Google also shows "You're seeing a limited view of Google Maps" to this
signed-out automated browser. Serper runs from a far-away datacenter IP, so it
has no local IP bias, and its ranks follow the map view.

Results: `scratch/rankworker-lavish-wellness-spa-salon-urlmode.*` and
`scratch/compare-rankworker-vs-serper-lavish-wellness-spa-salon-urlmode.json`.
The packers-and-movers grid was not run, because the brief said to run it only
if Lavish matched.

**Second run, far from home (2026-12-01):** Smart fix care, Kakkanad, Kochi
(about 190 km from the home IP), "washing machine repair", same settings:
9 searches in 342 s, no blocks, no parse errors. Here the worker's lists
*were* around Kochi (2–6 km from each cell) and changed from row to row. They
agree with Serper: both have the business outside the top 20 in 9/9 cells,
and the mean top-3 overlap is 2.3/3, with the top 2 identical in every cell.
Outputs: `scratch/*smart-fix-care-washing-machine-repair*`.

**Third run, same business, "fridge repair":** the worker and Serper again
both put Smart fix care outside the top 20 in 9/9 cells (Places says #1 in the
centre). But the worker returned **one identical list in all 9 cells**, centred
2.5–5.5 km from each point. Serper's lists changed from cell to cell, and the
mean top-3 overlap fell to 1.2/3. So far from home the worker follows the
*city*, not the individual grid point. It is still not a reliable grid-rank
source. Outputs: `scratch/*smart-fix-care-fridge-repair*`.

**Fourth run: Meera Spa, Edappally, Kochi, "massage spa"** (395 s, no
blocks or errors). It ranks **#1 in 9/9 cells in both the worker and Serper**,
so the rank matches in 9/9. Places has it at #1 in 8/9. Mean top-3 overlap is
1.7/3. The worker's list was again almost the same everywhere (2 distinct
top-10s) while Serper's varied from cell to cell. The worker sees 2 ads
(The Epic Wellness Spa, Bali Day Spa). Serper shows The Epic Wellness Spa as
an organic #3 in one cell. Review counts were still empty live, though ratings
were read: the "(N)" fallback doesn't match the live markup yet.

**Summary of the four runs:** the worker agrees with Serper on rank for a
clear #1 and for "not in the top 20". It doesn't reproduce street-level
changes across the grid, and the competitor overlap is 0–2.3/3. Near home it
is wrong.

The crawler itself (pacing, cap, cooldown, consent, parsing, CIDs, output,
comparison) works. The open problem is the *searcher location*. Until it is
solved, Serper stays the rank source for businesses near the worker's IP.
Untested: businesses far from the home IP (another district), where the
viewport may win as it does for Serper.

## Rules the worker follows (do not loosen these)

- **Paced like a person.** One browser, one page, one search at a time, with a
  random **15–45 s** pause between searches. A 3×3 grid takes about 5 minutes.
- **Daily cap: 150 searches**, counted per India calendar day in `state.json`.
  Each search is counted *before* it starts, so crashes still count.
- **CAPTCHA / "unusual traffic" = stop.** A `/sorry/` URL, a reCAPTCHA frame,
  or the "unusual traffic" text ends the run at once, marks the cell and run
  `blocked`, and writes a **6-hour cooldown** to `state.json`. The CLI refuses
  to start during a cooldown. The worker never solves, clicks through or works
  around a CAPTCHA, and uses no stealth/fingerprint plugins or solving
  services. Do not delete `state.json` to skip a cooldown.
- **Never logs in** to Google. It uses its own Chromium profile in
  `rank-worker/.profile/` (git-ignored), separate from any personal browser.
- **Consent pages:** always "Reject all".
- **Saves data:** images, fonts and media are blocked.
- **Parse errors:** if the page has no recognisable results list (Google
  changed the layout), the cell is marked `parse_error` and a screenshot plus
  the page HTML go to `rank-worker/debug/` (git-ignored). The rest of the grid
  still runs.

`state.json`, `.profile/`, `debug/`, `dist/` and `node_modules/` are
git-ignored (`rank-worker/.gitignore`).

## Selectors (explored 2026-12-01, headed, desktop and Pixel 7)

The worker reads only stable signals, never generated class names:

- the results list: `div[role="feed"]`
- each listing: `[role="article"]` containing `a[href*="/maps/place/"]`;
  its `aria-label` is the business name
- CID: the link's `!1s0x…:0x…` part — second hex number as a decimal BigInt;
  Places id: the link's `!19sChIJ…` part
- rating/reviews: `[role="img"][aria-label*="stars"]`, e.g. "4.6 stars 14 Reviews"
- ads: a leaf element whose whole text is "Sponsored" inside the article —
  listed under `ads`, never counted in the rank
- more results: scroll the feed until 20 organic listings or
  "You've reached the end of the list"

**Desktop is the chosen layout.** It shows the results list directly, and each
listing is a real place link carrying both the CID and the Places id.

**Mobile (`devices['Pixel 7']`) is supported but not recommended.** Google
first shows an "Open the Google Maps app?" sheet (the worker picks "Keep using
web"), then hides the list behind "View list", and each listing is a
`<button>` without a place link — so there is no CID or place id unless each
listing is clicked (20 more page loads per search). In mobile mode the target
is matched by exact name only.

Fixtures for the parser tests are in `test/fixtures/` (only the results list,
tracking attributes removed; no personal data). To refresh them after a layout
change, run `node scripts/explore.mjs desktop --headed` (one search), then
`node scripts/make-fixture.mjs debug/explore-desktop.html test/fixtures/desktop-feed.html`.

## Phase B — worker mode (planned, not built)

The worker will **pull** jobs from the agent; the agent never connects in.

- `GET /rank-worker/next` with `Authorization: Bearer $RANK_WORKER_TOKEN` —
  returns one job `{ id, keyword, lat, lng, size, spacingKm, zoom, targetCid,
  targetName }` or `204` when idle. Every poll doubles as a **heartbeat**
  (worker version, searches left today, cooldown until), so the agent knows
  whether the worker is alive and usable.
- `POST /rank-worker/jobs/{id}` with the run JSON above. `status: blocked`,
  `parse_error` cells, `cooldown` and `daily_cap` tell the agent to **fall back
  to Serper** for the missing cells (or the whole job).
- Outbound HTTPS only; no open ports on the worker machine. Poll every
  30–60 s when idle; still one job at a time with the same pacing, cap and
  cooldown rules.
- The agent sets a job timeout (e.g. 15 min for a 3×3 grid) and falls back to
  Serper if the worker is silent.
- **Start on boot** on the old Core i3 PC: a Windows Task Scheduler task
  "At startup", running `node dist/worker.js` with the repo folder as the
  working directory, restarting on failure; `RANK_WORKER_TOKEN` and the agent
  URL in a local `.env` (git-ignored).
- Agent side (later): the two routes in `agent/src/server.ts`, a small job
  table, and the Serper fallback in the researcher.
