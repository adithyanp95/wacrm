#!/usr/bin/env node
// Rank worker CLI (Phase A): one rank grid from real Google Maps searches.
//
//   node dist/cli.js --keyword "massage spa" --lat 11.27 --lng 75.78 \
//     [--grid 3] [--km 1.5] [--zoom 13] [--target-cid 123…] [--target-name "…"] \
//     [--device desktop|mobile] [--headed] [--slug name] [--out dir]
//
// Writes <out>/rankworker-<slug>.json and .html (default out: ../scratch).

import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { MapsBrowser, type Device, type SearchMode } from './browser.js';
import { runGrid } from './run.js';
import { renderHtml, slugify } from './report.js';
import { checkGate, loadState } from './state.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const usage = `Usage: node dist/cli.js --keyword "massage spa" --lat 11.27 --lng 75.78 [--grid 3] [--km 1.5] [--zoom 13]
       [--target-cid <decimal cid>] [--target-name "Exact Name"] [--device desktop|mobile] [--headed] [--slug name] [--out dir]
       node dist/cli.js --status`;

const { values } = parseArgs({
  options: {
    keyword: { type: 'string' },
    lat: { type: 'string' },
    lng: { type: 'string' },
    grid: { type: 'string', default: '3' },
    km: { type: 'string', default: '1.5' },
    zoom: { type: 'string', default: '13' },
    'target-cid': { type: 'string' },
    'target-name': { type: 'string' },
    device: { type: 'string', default: 'desktop' },
    mode: { type: 'string', default: 'typed' },
    headed: { type: 'boolean', default: false },
    slug: { type: 'string' },
    out: { type: 'string' },
    status: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h' },
  },
});

const statePath = join(root, 'state.json');

if (values.help) {
  console.log(usage);
  process.exit(0);
}
if (values.status) {
  const now = new Date();
  const state = await loadState(statePath, now);
  const gate = checkGate(state, now);
  console.log(JSON.stringify({ ...state, canSearch: gate.ok, ...(gate.ok ? { left: gate.left } : { reason: gate.message }) }, null, 2));
  process.exit(0);
}

const lat = Number(values.lat);
const lng = Number(values.lng);
const size = Number(values.grid);
const spacingKm = Number(values.km);
const zoom = Number(values.zoom);
const device = values.device as Device;
const mode = values.mode as SearchMode;
const cid = values['target-cid']?.trim() || null;
if (
  !values.keyword?.trim() ||
  !Number.isFinite(lat) ||
  !Number.isFinite(lng) ||
  Math.abs(lat) > 90 ||
  Math.abs(lng) > 180 ||
  !Number.isFinite(zoom) ||
  zoom < 3 ||
  zoom > 21 ||
  !['desktop', 'mobile'].includes(device) ||
  !['typed', 'url'].includes(mode) ||
  (cid !== null && !/^\d{1,20}$/.test(cid))
) {
  console.error(usage);
  process.exit(1);
}
if (device === 'mobile' && cid) {
  console.warn('Note: mobile web listings carry no place links, so CIDs are unknown there — matching by --target-name only.');
}

// Refuse to even open the browser during a cooldown or at the cap.
const gate = checkGate(await loadState(statePath, new Date()), new Date());
if (!gate.ok) {
  console.error(`Not searching: ${gate.message}`);
  process.exit(3);
}

const outDir = resolve(values.out ?? (existsSync(join(root, '..', 'scratch')) ? join(root, '..', 'scratch') : join(root, 'out')));
const slug = slugify(values.slug ?? values['target-name'] ?? `${values.keyword}-${lat}-${lng}`);
const keyword = values.keyword.trim();

console.log(`Rank grid "${keyword}" at ${lat},${lng}: ${size}×${size}, ${spacingKm} km, zoom ${zoom}, ${device}, ${mode} search. ${gate.left} searches left today.`);
const browser = await MapsBrowser.open({ profileDir: join(root, '.profile'), debugDir: join(root, 'debug'), device, headed: values.headed, lat, lng, mode });
let run;
try {
  run = await runGrid(
    {
      keyword,
      lat,
      lng,
      size,
      spacingKm,
      zoom,
      device,
      target: { cid: device === 'mobile' ? null : cid, name: values['target-name'] ?? null },
      statePath,
      log: (l) => console.log(l),
    },
    browser,
  );
} finally {
  await browser.close();
}

await mkdir(outDir, { recursive: true });
const out = join(outDir, `rankworker-${slug}`);
await writeFile(`${out}.json`, JSON.stringify(run, null, 2), 'utf8');
await writeFile(`${out}.html`, renderHtml(run), 'utf8');

const fmt = (r: number | null, s: string) => (s === 'ok' ? String(r ?? '20+') : s === 'parse_error' ? 'ERR' : s === 'blocked' ? 'BLK' : '–').padStart(4);
console.log('\nRank grid (north row first):');
for (let row = 0; row < size; row++) {
  console.log(run.cells.filter((c) => c.row === row).map((c) => fmt(c.mapsRank, c.status)).join(' '));
}
const s = run.summary;
console.log(`\nStatus ${run.status} · found ${s.found}/${s.total} · top 3 ${s.inTop3} · avg ${s.averageRank ?? '–'} · parse errors ${s.parseErrors} · ${run.searches} searches in ${run.durationS} s`);
console.log(`Wrote ${out}.json and .html`);
process.exit(run.status === 'blocked' ? 2 : 0);
