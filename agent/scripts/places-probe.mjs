#!/usr/bin/env node
// SEO Researcher, phase 0: run the Places probe on one business.
//
//   cd agent && npm run build
//   node scripts/places-probe.mjs "https://maps.app.goo.gl/xxxx"
//   node scripts/places-probe.mjs --website example.com --name "Example Dental"
//   node scripts/places-probe.mjs "<maps link>" --keyword "dentist" --keyword "dental clinic kakkanad"
//
// Options: --grid-km 1.5  --grid-size 3  --radius 1000
// API key: GOOGLE_PLACES_API_KEY, or the first line of google_places_api.txt
// in the repo root (keep that file out of git via .git/info/exclude).
// Writes scratch/probe-<name>.json and .html in the repo root.
// Every run makes live, billed Places API calls; the HTML shows the cost.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PlacesClient } from '../dist/seo/places.js';
import { runProbe } from '../dist/seo/probe.js';
import { renderProbeHtml } from '../dist/seo/probe-html.js';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    website: { type: 'string' },
    name: { type: 'string' },
    keyword: { type: 'string', multiple: true },
    'grid-km': { type: 'string' },
    'grid-size': { type: 'string' },
    radius: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help || (!positionals[0] && !values.website)) {
  console.log(
    'Usage: node scripts/places-probe.mjs "<google maps link>" [--keyword "..."]...\n' +
      '       node scripts/places-probe.mjs --website example.com [--name "Business name"]\n' +
      'Options: --grid-km 1.5 --grid-size 3 --radius 1000',
  );
  process.exit(values.help ? 0 : 1);
}

async function apiKey() {
  if (process.env.GOOGLE_PLACES_API_KEY) return process.env.GOOGLE_PLACES_API_KEY.trim();
  try {
    const text = await readFile(join(repoRoot, 'google_places_api.txt'), 'utf8');
    const key = text.split(/\r?\n/)[0].trim();
    if (key) return key;
  } catch {
    /* fall through */
  }
  console.error('No API key: set GOOGLE_PLACES_API_KEY or put it in google_places_api.txt in the repo root.');
  process.exit(1);
}

function number(value, name) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) {
    console.error(`--${name} must be a number`);
    process.exit(1);
  }
  return n;
}

const client = new PlacesClient({ apiKey: await apiKey() });
const input = {
  mapsLink: positionals[0],
  website: values.website,
  name: values.name,
  keywords: values.keyword,
  gridKm: number(values['grid-km'], 'grid-km'),
  gridSize: number(values['grid-size'], 'grid-size'),
  radiusM: number(values.radius, 'radius'),
};

try {
  const result = await runProbe(input, client, { onProgress: (m) => console.log(m) });
  const slug =
    (result.place.name ?? result.place.id)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'place';
  const dir = join(repoRoot, 'scratch');
  await mkdir(dir, { recursive: true });
  const base = join(dir, `probe-${slug}`);
  await writeFile(`${base}.json`, JSON.stringify(result, null, 2), 'utf8');
  await writeFile(`${base}.html`, renderProbeHtml(result), 'utf8');

  console.log(`\n${result.place.name} — ${result.place.category ?? ''}`);
  console.log(`Rating ${result.place.rating ?? '–'} (${result.place.reviews ?? 0} reviews), matched by ${result.matchedBy}`);
  for (const k of result.keywords) {
    const s = k.summary;
    console.log(`"${k.keyword}": found ${s.found}/${s.total}, top 3 in ${s.inTop3}, avg rank ${s.averageRank ?? '–'}`);
  }
  for (const w of result.warnings) console.log(`! ${w}`);
  console.log(`Cost ≈ $${result.cost.estimateUsd.toFixed(3)} (${JSON.stringify(result.cost.calls)})`);
  console.log(`Wrote ${base}.html and .json`);
} catch (err) {
  console.error(`Probe failed: ${err instanceof Error ? err.message : String(err)}`);
  if (client.tally.estimateUsd() > 0) console.error(`Cost so far ≈ $${client.tally.estimateUsd().toFixed(3)}`);
  process.exit(1);
}
