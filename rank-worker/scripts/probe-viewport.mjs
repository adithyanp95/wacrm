#!/usr/bin/env node
// Experiment (counted against the daily cap, honours the cooldown): one
// typed search at a point, read the "limited view" note, then tick
// "Update results when map moves" and read the list again.
//   node scripts/probe-viewport.mjs <lat> <lng> "<keyword>" [--headed]
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { checkGate, loadState, recordSearch, saveState, recordBlock } from '../dist/state.js';
import { extractRaw, rankListings } from '../dist/parse.js';
import { blockReason, mapsViewUrl } from '../dist/detect.js';

const [lat, lng] = process.argv.slice(2, 4).map(Number);
const keyword = process.argv[4];
const root = fileURLToPath(new URL('../', import.meta.url));
const statePath = `${root}state.json`;
let state = await loadState(statePath, new Date());
const gate = checkGate(state, new Date());
if (!gate.ok) throw new Error(gate.message);
state = recordSearch(state, new Date());
await saveState(statePath, state);

const ctx = await chromium.launchPersistentContext(`${root}.profile`, {
  headless: !process.argv.includes('--headed'),
  viewport: { width: 1366, height: 900 },
  locale: 'en-IN',
  timezoneId: 'Asia/Kolkata',
  geolocation: { latitude: lat, longitude: lng },
  permissions: ['geolocation'],
});
await ctx.route('**/*', (r) => (['image', 'font', 'media'].includes(r.request().resourceType()) ? r.abort() : r.continue()));
const page = ctx.pages()[0] ?? (await ctx.newPage());
const read = async (label) => {
  const raw = await page.evaluate(`(${extractRaw.toString()})(document)`);
  const l = rankListings(raw.listings).filter((x) => !x.sponsored);
  const pts = l.map((x) => /!3d([\d.]+)!4d([\d.]+)/.exec(x.href)).filter(Boolean).map((m) => [Number(m[1]), Number(m[2])]);
  const c = pts.length ? [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length] : null;
  console.log(`\n${label}: ${l.length} organic, centroid ${c?.map((v) => v.toFixed(4)).join(',')} url ${page.url().slice(0, 110)}`);
  l.slice(0, 8).forEach((x) => console.log(`  ${x.rank}. ${x.name} ${x.cid === '9572544303205532181' ? '<== LAVISH' : ''}`));
  const lav = l.find((x) => x.cid === '9572544303205532181');
  console.log(`  Lavish rank: ${lav ? lav.rank : '20+'}`);
  return l;
};
const blocked = async () => blockReason({ url: page.url(), text: await page.locator('body').innerText().catch(() => ''), frameUrls: page.frames().map((f) => f.url()) });
try {
  if (process.env.PROBE_URL) {
    console.log('goto', process.env.PROBE_URL.slice(0, 160));
    await page.goto(process.env.PROBE_URL, { waitUntil: 'commit', timeout: 45000 });
  } else {
  await page.goto(mapsViewUrl(lat, lng, 13), { waitUntil: 'commit', timeout: 45000 });
  const box = page.locator('input[name="q"]').first();
  await box.waitFor({ state: 'visible', timeout: 25000 });
  await page.waitForTimeout(1500);
  await box.click();
  await box.pressSequentially(keyword, { delay: 90 });
  await box.press('Enter');
  }
  await page.locator('div[role="feed"]').waitFor({ timeout: 25000 });
  await page.waitForTimeout(3000);
  let b = await blocked();
  if (b) throw Object.assign(new Error('blocked'), { block: b });
  for (let i = 0; i < 6; i++) { await page.evaluate(() => { const f = document.querySelector('div[role="feed"]'); if (f) f.scrollTop = f.scrollHeight; }); await page.waitForTimeout(2000); }
  await read('First search');
  if (process.env.PROBE_ONLY) throw new Error('done');

  const seeMore = page.getByRole('button', { name: /^see more$/i }).first();
  if (await seeMore.isVisible().catch(() => false)) {
    await seeMore.click();
    await page.waitForTimeout(2000);
    const dlg = await page.locator('[role="dialog"]').last().innerText().catch(() => '');
    console.log(`\n"Limited view" explanation:\n${dlg.slice(0, 800)}`);
    await writeFile(`${root}debug/limited-view.txt`, dlg, 'utf8');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1000);
  } else console.log('\n(no limited-view note)');

  const cb = page.getByRole('checkbox', { name: /update results when map moves/i }).first();
  if (await cb.isVisible().catch(() => false)) {
    await cb.click();
    await page.waitForTimeout(1500);
    // Nudge the map back to the grid point so the list refreshes for this view.
    await page.goto(page.url().replace(/@[-\d.]+,[-\d.]+,[\d.]+z/, `@${lat},${lng},13z`), { waitUntil: 'commit' }).catch(() => {});
    await page.locator('div[role="feed"]').waitFor({ timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(4000);
    b = await blocked();
    if (b) throw Object.assign(new Error('blocked'), { block: b });
    console.log(`checkbox now: ${await cb.getAttribute('aria-checked').catch(() => '?')}`);
    for (let i = 0; i < 6; i++) {
      await page.evaluate(() => { const f = document.querySelector('div[role="feed"]'); if (f) f.scrollTop = f.scrollHeight; });
      await page.waitForTimeout(2000);
    }
    await read('After "Update results when map moves"');
  } else console.log('no checkbox');
  await page.screenshot({ path: `${root}debug/probe-viewport.png` });
} catch (err) {
  if (err.block) {
    state = recordBlock(state, new Date(), page.url(), err.block);
    await saveState(statePath, state);
    console.log('BLOCKED — cooldown set', state.cooldownUntil);
  } else console.log('error', err.message.split('\n')[0]);
} finally {
  await ctx.close();
}
