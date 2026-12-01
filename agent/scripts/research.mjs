#!/usr/bin/env node
// SEO Researcher: run a quick look or deep research on one business and
// write what the sales agent would read, plus the PDF.
//
//   cd agent && npm run build
//   node scripts/research.mjs "https://maps.app.goo.gl/xxxx" --depth quick
//   node scripts/research.mjs "<maps link>" --depth deep [--keyword "..."]... [--business-type "..."]
//   node scripts/research.mjs --website example.com --name "Example Spa" --depth deep
//
// Keys (repo-root .txt files, kept out of git via .git/info/exclude, or env):
//   google_places_api.txt / GOOGLE_PLACES_API_KEY   (required; also tried for PageSpeed)
//   serper.dev_api.txt    / SERPER_API_KEY          (required)
//   openai_key.txt        / OPENAI_API_KEY          (optional: keyword picking + report wording + Malayalam script)
// Writes scratch/research-<depth>-<name>.json, .txt (agent brief + texts) and, for deep, .pdf.
// Live, billed calls: quick ≈ 3 Serper credits + 1–2 Places calls; deep ≈ 51 credits.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PlacesClient } from '../dist/seo/places.js';
import { SerperClient } from '../dist/seo/serper.js';
import { deepResearch, quickLook } from '../dist/seo/research.js';
import { llmKeywordPicker } from '../dist/seo/keywords.js';
import { agentBrief, writeReport } from '../dist/seo/findings.js';
import { renderReportPdf } from '../dist/seo/pdf.js';
import { callOpenAi } from '../dist/brain.js';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    depth: { type: 'string', default: 'quick' },
    website: { type: 'string' },
    name: { type: 'string' },
    'business-type': { type: 'string' },
    keyword: { type: 'string', multiple: true },
    model: { type: 'string', default: process.env.OPENAI_MODEL ?? 'gpt-5.4-mini' },
    brand: { type: 'string', default: 'Cybersenda' },
    contact: { type: 'string' },
    'no-pagespeed': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});
if (values.help || (!positionals[0] && !values.website) || !['quick', 'deep'].includes(values.depth)) {
  console.log('Usage: node scripts/research.mjs "<maps link>" [--website x.com] [--depth quick|deep] [--keyword "..."]... [--business-type "..."]');
  process.exit(values.help ? 0 : 1);
}

async function key(envName, file, required) {
  if (process.env[envName]?.trim()) return process.env[envName].trim();
  try {
    const k = (await readFile(join(repoRoot, file), 'utf8')).split(/\r?\n/)[0].trim();
    if (k) return k;
  } catch {
    /* fall through */
  }
  if (required) {
    console.error(`No ${envName}: put it in ${file} in the repo root.`);
    process.exit(1);
  }
  return null;
}

const placesKey = await key('GOOGLE_PLACES_API_KEY', 'google_places_api.txt', true);
const serperKey = await key('SERPER_API_KEY', 'serper.dev_api.txt', true);
const openaiKey = (await key('OPENAI_API_KEY', 'openai_api.txt', false)) ?? (await key('OPENAI_API_KEY', 'openai_key.txt', false));
const llm = openaiKey
  ? (system, user) =>
      callOpenAi({ apiKey: openaiKey, model: values.model, system, turns: [{ role: 'user', content: user }], timeoutMs: 60_000 })
  : null;
if (!llm) console.log('No OpenAI key: keywords come from the Google category and the report uses template wording (no Malayalam script).');

const deps = {
  places: new PlacesClient({ apiKey: placesKey }),
  rank: new SerperClient({ apiKey: serperKey }),
  pickKeywords: llm ? llmKeywordPicker(llm) : undefined,
  pageSpeedKey: values['no-pagespeed'] ? null : placesKey,
  onProgress: (m) => console.log(m),
};
const input = {
  mapsLink: positionals[0] ?? null,
  website: values.website ?? null,
  name: values.name ?? null,
  businessType: values['business-type'] ?? null,
  keywords: values.keyword,
};

let r;
try {
  r = values.depth === 'deep' ? await deepResearch(input, deps) : await quickLook(input, deps);
} catch (err) {
  console.error(`Research failed: ${err instanceof Error ? err.message : String(err)}`);
  console.error(`Spent so far: ${deps.rank.credits} Serper credits, ~$${deps.places.tally.estimateUsd()} Places`);
  process.exit(1);
}

const text = await writeReport(r, llm);
const brief = agentBrief(r);
const slug = (r.business.name ?? 'business').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'business';
const dir = join(repoRoot, 'scratch');
await mkdir(dir, { recursive: true });
const out = join(dir, `research-${r.depth}-${slug}`);
await writeFile(`${out}.json`, JSON.stringify({ research: r, text }, null, 2), 'utf8');
await writeFile(
  `${out}.txt`,
  [
    `== What the sales agent reads ("Business on Google") ==`,
    brief,
    '',
    `== Report text (${text.writtenBy}) ==`,
    `Headline: ${text.headline}`,
    ...text.findings.map((f) => `- ${f}`),
    'Next steps:',
    ...text.nextSteps.map((s, i) => `${i + 1}. ${s}`),
    '',
    `== Malayalam voice script ==`,
    text.voiceScript ?? '(none: no OpenAI key or no usable script)',
  ].join('\n'),
  'utf8',
);
if (r.depth === 'deep') {
  await writeFile(`${out}.pdf`, await renderReportPdf(r, text, { brand: values.brand, contact: values.contact ?? null }));
}

console.log(`\n${brief}\n`);
console.log(`Match: ${r.match.sure ? 'sure' : 'NOT sure'} (${r.match.how}) · ${r.credits} Serper credits · ~$${r.placesUsd} Places · ${Math.round(r.tookMs / 1000)} s`);
if (r.warnings.length) console.log(`Warnings:\n- ${r.warnings.join('\n- ')}`);
console.log(`Wrote ${out}.json, .txt${r.depth === 'deep' ? ' and .pdf' : ''}`);
