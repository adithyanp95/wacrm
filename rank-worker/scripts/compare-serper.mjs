#!/usr/bin/env node
// Compare a rank-worker run with an existing Serper comparison for the
// same grid points (no API calls; reads two JSON files).
//
//   npm run build
//   node scripts/compare-serper.mjs ../scratch/rankworker-<slug>.json ../scratch/compare-serper-<slug>.json
//
// Writes ../scratch/compare-rankworker-vs-serper-<slug>.json next to the worker file.

import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { pairCells, summarizePairs } from '../dist/compare.js';

const [workerPath, serperPath] = process.argv.slice(2).map((p) => resolve(p));
if (!workerPath || !serperPath) {
  console.log('Usage: node scripts/compare-serper.mjs <rankworker-*.json> <compare-serper-*.json>');
  process.exit(1);
}
const worker = JSON.parse(await readFile(workerPath, 'utf8'));
const serper = JSON.parse(await readFile(serperPath, 'utf8'));
if (worker.keyword !== serper.keyword || worker.zoom !== serper.zoom) {
  console.warn(`Warning: keyword/zoom differ — worker "${worker.keyword}" z${worker.zoom}, Serper "${serper.keyword}" z${serper.zoom}`);
}

const cells = pairCells(worker.cells, serper.cells);
const summary = summarizePairs(cells);

// Names for ids, from the worker's listings.
const names = new Map();
for (const c of worker.cells) for (const l of c.listings) names.set(l.placeId ?? `cid:${l.cid}`, l.name);
const nm = (id) => names.get(id) ?? id;

const size = worker.grid.size;
const fmt = (c, key) => (c.status !== 'ok' && key === 'workerRank' ? c.status.slice(0, 3).toUpperCase() : String(c[key] ?? '20+')).padStart(4);
console.log(`"${worker.keyword}" z${worker.zoom} — worker (${worker.device}) vs Serper, north row first\n`);
console.log('Worker            Serper');
for (let row = 0; row < size; row++) {
  const line = cells.filter((c) => c.row === row);
  console.log(`${line.map((c) => fmt(c, 'workerRank')).join('')}      ${line.map((c) => fmt(c, 'serperRank')).join('')}`);
}
console.log(
  `\nCompared ${summary.compared}/${summary.cells} cells · same rank ${summary.sameRank} · within ±1 ${summary.withinOne} · both 20+ ${summary.bothMissing} · found by one only ${summary.foundByOneOnly}`,
);
console.log(`Mean rank gap ${summary.meanRankGap ?? '–'} · mean top-3 overlap ${summary.meanTop3Overlap}/3`);
console.log(`Worker run: status ${worker.status}, ${worker.searches} searches, ${worker.durationS} s, parse errors ${worker.summary.parseErrors}, blocked ${worker.summary.blocked}`);
console.log('\nTop 3 per cell (worker | Serper):');
for (const c of cells) {
  console.log(`[${c.row},${c.col}] ${c.workerTop.map(nm).join(' · ')}  |  ${c.serperTop.map(nm).join(' · ')}  (overlap ${c.top3Overlap})`);
}

const out = join(dirname(workerPath), basename(workerPath).replace(/^rankworker-/, 'compare-rankworker-vs-serper-'));
await writeFile(out, JSON.stringify({ keyword: worker.keyword, zoom: worker.zoom, worker: workerPath, serper: serperPath, summary, cells }, null, 2), 'utf8');
console.log(`\nWrote ${out}`);
