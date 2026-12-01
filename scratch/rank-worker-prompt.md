Build a local **Google Maps rank checker** ("rank worker") that I can test on this Windows laptop first. Later, it may move to an old PC or another machine as the main rank source for our SEO Researcher, with Serper as the fallback.

## Context
- Repo: `D:\whatsappcrm`, branch `feat/agent-seo-researcher`. Don't switch branches, and don't commit until I say so.
- Our AI agent (`agent/`) already has:
  - grid maths: `agent/src/seo/grid.ts`
  - Maps link parsing: `agent/src/seo/links.ts`
  - Places client: `agent/src/seo/places.ts`
  - a Serper client: `agent/src/seo/serper.ts`
  - a comparison tool: `agent/scripts/compare-dataforseo.mjs`, with `agent/src/seo/compare.ts`
- Earlier tests showed the Places API gets local rank and nearest competitors wrong. So ranks must come from real Google Maps searches.
- `scratch/` already has probe and Serper comparison results for 3 businesses (same 3×3 grid points, zoom 13):
  - `scratch/probe-kerala-road-lines-packers-and-movers.json` and `scratch/compare-serper-kerala-road-lines-packers-and-movers.json`, keyword "packers and movers"
  - `scratch/probe-lavish-wellness-spa-salon.json` and `scratch/compare-serper-lavish-wellness-spa-salon.json`, keyword "massage spa"
  - `scratch/probe-beauty-spot-wellness-spa.json`, keyword "spa"
- Laptop: Windows 11, Node 24. Use PowerShell or Node scripts for testing, not curl, because curl in Git Bash garbles non-Latin text.

## What to build now (Phase A: standalone CLI only)
Create a new folder `rank-worker/` with its own `package.json`, using TypeScript (ESM) plus Playwright (Chromium) and vitest. Reuse `grid.ts` logic from `agent/` by copying or importing it; don't rewrite it differently.

CLI: `node dist/cli.js --keyword "massage spa" --lat 11.27 --lng 75.78 [--grid 3] [--km 1.5] [--zoom 13] [--target-cid 123…] [--target-name "…"] [--device desktop|mobile] [--headed]`
- Build the grid points with the same maths as `agent/src/seo/grid.ts` (north row first).
- For each point, open `https://www.google.com/maps/search/<keyword>/@<lat>,<lng>,<zoom>z?hl=en&gl=in` in one Chromium browser, one page at a time.
- Set the browser's geolocation to the point too, with locale `en-IN` and timezone `Asia/Kolkata`.
- Read up to 20 organic listings in order. For each, record:
  - rank, name
  - **CID** (decoded from the listing link's `!1s0x…:0x…` part: the second hex number as a decimal BigInt)
  - the place link, rating and review count, if shown
- Mark "Sponsored" listings separately; they must not count toward rank.
- Scroll the results list until there are 20 listings or no more load.
- Find the target business by CID (preferred) or exact name, and record its rank, or null if not in the top 20.
- Output `scratch/rankworker-<slug>.json` in the same shape as the Serper comparison, so `compare.ts` can compare worker ranks with Serper and Places. Also output a small HTML grid.
- Add a script, or a mode of `agent/scripts/compare-dataforseo.mjs`, that compares a rank-worker result with an existing `compare-serper-*.json` for the same points: same rank, within ±1, top-3 overlap.

## Behaviour rules (required)
- **Pace like a person:**
  - a random 15–45 s pause between searches
  - a daily cap of 150 searches, stored in a small local file
  - one browser at a time
- **Save data:** block images, fonts and media requests.
- **Cookie or consent page:** choose the most private option ("Reject all").
- **Never log in** to a Google account. Use a dedicated browser profile folder `rank-worker/.profile/`, added to `.gitignore`.
- **CAPTCHA or "unusual traffic":** detect a `/sorry/` URL, a reCAPTCHA frame or that text. Then **stop immediately**, mark the run `blocked`, and write a 6-hour cooldown to the local state file. Do **not** try to solve, click through or get around the CAPTCHA. Don't use stealth or fingerprint-spoofing plugins or CAPTCHA-solving services.
- **Empty or unrecognised page** (Google changed its layout): mark the cell `parse_error`, and save a screenshot plus the page HTML to `rank-worker/debug/` (git-ignored) so the selectors can be fixed.
- **Robust selectors:** prefer stable signals such as ARIA roles and labels, `div[role="feed"]`, and `/maps/place/` links over generated class names. First, explore the page in `--headed` mode to find reliable selectors, for both the desktop and the mobile (Playwright `devices['Pixel 7']`) layouts. Pick the one that extracts reliably, and say which you chose and why.

## Tests
Write vitest unit tests, with **no live Google calls** in tests, for:
- CID decoding
- grid points
- target matching
- the daily cap and cooldown state
- result parsing, from saved HTML fixtures captured during exploration (remove any personal data)

## Validation run (live, on this laptop, my home internet)
1. Run the Lavish spa grid ("massage spa", centre = the `place.lat/lng` from its probe JSON, 3×3, 1.5 km, zoom 13), with the pacing above.
2. Compare it with `scratch/compare-serper-lavish-wellness-spa-salon.json`.
3. Report: per-cell ranks side by side, same rank / ±1 / top-3 overlap, any blocks or parse errors, and total run time.
4. If it matches Serper well, do the same for the packers and movers grid.

## Not now (Phase B, only plan it in the README)
Worker mode:
- It **pulls** jobs from our agent: `GET /rank-worker/next` and `POST /rank-worker/jobs/{id}`, with a bearer token `RANK_WORKER_TOKEN`, outbound HTTPS only.
- It sends a heartbeat on each poll.
- It reports `blocked` and `parse_error`, so the agent can fall back to Serper.
- It starts on boot on the old PC.

Don't build Phase B or touch `agent/src/server.ts` yet.

## Done means
- `rank-worker/` builds and its tests pass.
- A README covers setup on a fresh Windows machine (Node, `npx playwright install chromium`), CLI usage and the rules above.
- One live validation run is done and compared with Serper, and you've reported the results to me.
- Nothing is committed; ask me first.
