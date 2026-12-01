#!/usr/bin/env node
// Selector exploration: opens ONE Google Maps search (desktop or mobile),
// saves the page HTML + screenshot to debug/explore-<device>.* and prints
// what stable signals are present. No consent bypass beyond "Reject all";
// stops on any CAPTCHA / unusual-traffic page.
//   node scripts/explore.mjs desktop|mobile [--headed]
import { chromium, devices } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const device = process.argv[2] === 'mobile' ? 'mobile' : 'desktop';
const headed = process.argv.includes('--headed');
const root = fileURLToPath(new URL('../', import.meta.url));
const url = 'https://www.google.com/maps/search/massage%20spa/@11.268267,75.778658,13z?hl=en&gl=in';

const ctxOpts = {
  ...(device === 'mobile' ? devices['Pixel 7'] : { viewport: { width: 1366, height: 900 } }),
  locale: 'en-IN',
  timezoneId: 'Asia/Kolkata',
  geolocation: { latitude: 11.268267, longitude: 75.778658 },
  permissions: ['geolocation'],
};
const ctx = await chromium.launchPersistentContext(`${root}.profile`, { headless: !headed, ...ctxOpts });
await ctx.route('**/*', (r) => (['image', 'font', 'media'].includes(r.request().resourceType()) ? r.abort() : r.continue()));
const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.goto(url, { waitUntil: 'commit', timeout: 45000 });
console.log('landed', page.url());
if (/consent\.google\./.test(page.url())) {
  const btn = page.getByRole('button', { name: /reject all/i }).first();
  console.log('consent page; reject-all visible:', await btn.isVisible().catch(() => false));
  await btn.click();
  await page.waitForURL(/google\.[a-z.]+\/maps/, { timeout: 30000 });
}
await page.waitForTimeout(6000);
if (device === 'mobile') {
  // "Open the Google Maps app?" interstitial, then the list sits behind "View list".
  const keep = page.getByRole('button', { name: /keep using web/i }).first();
  if (await keep.isVisible().catch(() => false)) {
    await keep.click({ timeout: 5000 }).then(() => console.log('dismissed app prompt'), (e) => console.log('keep click failed', e.message.split('\n')[0]));
  }
  const view = page.getByText(/^view list$/i).first();
  if (await view.isVisible().catch(() => false)) {
    await view.click({ timeout: 5000 }).then(() => console.log('opened list'), (e) => console.log('view click failed', e.message.split('\n')[0]));
    await page.waitForTimeout(5000);
  }
}
const u = page.url();
const text = await page.locator('body').innerText().catch(() => '');
if (/\/sorry\//.test(u) || /unusual traffic/i.test(text)) {
  console.log('BLOCKED — stopping', u);
  await ctx.close();
  process.exit(2);
}
const info = await page.evaluate(() => {
  const feed = document.querySelector('div[role="feed"]');
  const links = [...document.querySelectorAll('a[href*="/maps/place/"]')];
  return {
    feed: !!feed,
    feedLabel: feed?.getAttribute('aria-label') ?? null,
    articles: document.querySelectorAll('[role="article"]').length,
    placeLinks: links.length,
    first: links.slice(0, 4).map((a) => ({ label: a.getAttribute('aria-label'), href: a.href.slice(0, 400) })),
    sponsored: [...document.querySelectorAll('*')].filter((e) => e.childElementCount === 0 && /^Sponsored$/i.test(e.textContent?.trim() ?? '')).length,
  };
});
console.log(JSON.stringify(info, null, 2));
await mkdir(`${root}debug`, { recursive: true });
await writeFile(`${root}debug/explore-${device}.html`, await page.content(), 'utf8');
await page.screenshot({ path: `${root}debug/explore-${device}.png` });
await ctx.close();
