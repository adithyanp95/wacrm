#!/usr/bin/env node
// SEO Researcher, phase 0: rerun a probe's rank grid as REAL Google Maps
// searches (from each grid point's map position) and compare with the
// Places API ranks.
//
//   cd agent && npm run build
//   node scripts/compare-dataforseo.mjs ../scratch/probe-<name>.json [--keyword "..."] [--zoom 13] [--provider serper|dataforseo]
//
// Providers (keys live in repo-root .txt files kept out of git via
// .git/info/exclude):
//   serper (default): serper.dev_api.txt (or SERPER_API_KEY). 3 credits
//     per search; lists only places inside the map view; no ads.
//   dataforseo: dataforseo_api.txt, line 1 = API login, line 2 = API
//     password (or DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD). ~$0.002 per
//     search; includes "Sponsored" listings.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DataForSeoClient } from '../dist/seo/dataforseo.js';
import { SerperClient } from '../dist/seo/serper.js';
import { overlap, summarizeComparison } from '../dist/seo/compare.js';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    keyword: { type: 'string' },
    zoom: { type: 'string' },
    provider: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});
const provider = values.provider ?? 'serper';
if (values.help || !positionals[0] || !['serper', 'dataforseo'].includes(provider)) {
  console.log('Usage: node scripts/compare-dataforseo.mjs <probe json> [--keyword "..."] [--zoom 13] [--provider serper|dataforseo]');
  process.exit(values.help ? 0 : 1);
}

async function serperKey() {
  if (process.env.SERPER_API_KEY) return process.env.SERPER_API_KEY.trim();
  try {
    const key = (await readFile(join(repoRoot, 'serper.dev_api.txt'), 'utf8')).split(/\r?\n/)[0].trim();
    if (key) return key;
  } catch {
    /* fall through */
  }
  console.error('No Serper key: put it in serper.dev_api.txt in the repo root.');
  process.exit(1);
}

async function credentials() {
  if (process.env.DATAFORSEO_LOGIN && process.env.DATAFORSEO_PASSWORD) {
    return { login: process.env.DATAFORSEO_LOGIN.trim(), password: process.env.DATAFORSEO_PASSWORD.trim() };
  }
  try {
    const [login, password] = (await readFile(join(repoRoot, 'dataforseo_api.txt'), 'utf8'))
      .split(/\r?\n/)
      .map((l) => l.trim());
    if (login && password) return { login, password };
  } catch {
    /* fall through */
  }
  console.error('No DataForSEO credentials: put the API login on line 1 and API password on line 2 of dataforseo_api.txt in the repo root.');
  process.exit(1);
}

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const probePath = resolve(positionals[0]);
const probe = JSON.parse(await readFile(probePath, 'utf8'));
const grid = values.keyword ? probe.keywords.find((k) => k.keyword === values.keyword) : probe.keywords[0];
if (!grid) {
  console.error(`The probe has no grid for "${values.keyword}". It has: ${probe.keywords.map((k) => k.keyword).join(', ')}`);
  process.exit(1);
}
const zoom = values.zoom ? Number(values.zoom) : 13;
const selfId = probe.place.id;
const selfCid = probe.link?.cid ?? null;
const isSelf = (item) => item.placeId === selfId || (selfCid !== null && item.cid === selfCid);

const client =
  provider === 'serper' ? new SerperClient({ apiKey: await serperKey() }) : new DataForSeoClient(await credentials());
const spent = () => (provider === 'serper' ? `${client.credits} Serper credits` : `$${client.spentUsd}`);
const names = new Map();
for (const k of probe.keywords) for (const c of k.cells) for (const t of c.top) if (t.name) names.set(t.id, t.name);
names.set(selfId, probe.place.name);

console.log(`Comparing "${grid.keyword}" for ${probe.place.name} at ${grid.cells.length} points (${provider}, zoom ${zoom})…`);
const cells = [];
try {
  for (const cell of grid.cells) {
    const { items } = await client.mapsSearch({ keyword: grid.keyword, lat: cell.lat, lng: cell.lng, zoom });
    const organic = items.filter((i) => i.kind === 'organic');
    for (const i of items) if (i.placeId && i.title) names.set(i.placeId, i.title);
    const self = organic.find(isSelf);
    const placesTop = cell.top.map((t) => t.id);
    const mapsTop = organic.slice(0, 3).map((i) => i.placeId ?? `cid:${i.cid}`);
    cells.push({
      row: cell.row,
      col: cell.col,
      lat: cell.lat,
      lng: cell.lng,
      placesRank: cell.rank,
      mapsRank: self ? self.rank : null,
      placesTop,
      mapsTop,
      top3Overlap: overlap(placesTop, mapsTop),
      ads: items.filter((i) => i.kind === 'paid').map((i) => i.title ?? '?'),
    });
    process.stdout.write('.');
  }
} catch (err) {
  console.error(`\nComparison failed: ${err instanceof Error ? err.message : String(err)}`);
  console.error(`Spent so far: ${spent()}`);
  process.exit(1);
}

const summary = summarizeComparison(cells);
const size = probe.grid.size;
const fmt = (r) => String(r ?? '20+').padStart(3);
console.log(`\n\nPlaces API rank      Google Maps rank (${provider})`);
for (let row = 0; row < size; row++) {
  const line = cells.filter((c) => c.row === row);
  console.log(`${line.map((c) => fmt(c.placesRank)).join(' ')}        ${line.map((c) => fmt(c.mapsRank)).join(' ')}`);
}
console.log(`\nSame rank: ${summary.sameRank}/${summary.cells} · within ±1: ${summary.withinOne}/${summary.cells} · found by only one: ${summary.foundByOneOnly}`);
console.log(`Average rank gap: ${summary.meanRankGap ?? '–'} · average top-3 overlap: ${summary.meanTop3Overlap}/3 · points with ads: ${summary.cellsWithAds}`);
console.log(`Cost: ${spent()} for ${client.calls} searches`);

const nameOf = (id) => esc(names.get(id) ?? id);
const cellHtml = (c) => `<div class="cell">
<div class="ranks"><span>Places <b>${c.placesRank ?? '20+'}</b></span><span>Maps <b>${c.mapsRank ?? '20+'}</b></span></div>
<div class="cols"><ol>${c.placesTop.map((id) => `<li${id === selfId ? ' class="self"' : ''}>${nameOf(id)}</li>`).join('')}</ol>
<ol>${c.mapsTop.map((id) => `<li${id === selfId ? ' class="self"' : ''}>${nameOf(id)}</li>`).join('')}</ol></div>
<div class="meta">top-3 overlap ${c.top3Overlap}/3${c.ads.length ? ` · ads: ${c.ads.map(esc).join(', ')}` : ''}</div></div>`;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Places vs Google Maps — ${esc(probe.place.name)}</title>
<style>body{font:14px/1.4 system-ui,sans-serif;max-width:1100px;margin:0 auto;padding:16px}
.grid{display:grid;gap:6px;grid-template-columns:repeat(${size},1fr)}.cell{border:1px solid #ddd;border-radius:8px;padding:8px;font-size:12px}
.ranks{display:flex;justify-content:space-between;font-size:14px}.cols{display:grid;grid-template-columns:1fr 1fr;gap:6px}
ol{margin:4px 0;padding-left:16px}li.self{font-weight:700}.meta{color:#666}</style></head><body>
<h1>${esc(probe.place.name)} — “${esc(grid.keyword)}”</h1>
<p>Left list in each cell: Places API top 3. Right list: real Google Maps top 3 (${provider}, zoom ${zoom}, from the cell's map position).</p>
<p>Same rank ${summary.sameRank}/${summary.cells} · within ±1 ${summary.withinOne}/${summary.cells} · found by only one ${summary.foundByOneOnly} · average gap ${summary.meanRankGap ?? '–'} · average top-3 overlap ${summary.meanTop3Overlap}/3 · points with ads ${summary.cellsWithAds} · cost ${esc(spent())}</p>
<div class="grid">${cells.map(cellHtml).join('')}</div></body></html>`;

const dir = join(repoRoot, 'scratch');
await mkdir(dir, { recursive: true });
const out = join(dir, basename(probePath, '.json').replace(/^probe-/, `compare-${provider}-`));
await writeFile(`${out}.json`, JSON.stringify({ keyword: grid.keyword, zoom, provider, summary, cells, cost: spent() }, null, 2), 'utf8');
await writeFile(`${out}.html`, html, 'utf8');
console.log(`Wrote ${out}.html and .json`);
