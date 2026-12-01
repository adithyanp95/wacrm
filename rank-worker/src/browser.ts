// One Chromium browser, one page, one search at a time. Never logs in,
// never touches a CAPTCHA: on a block page it reports `blocked` and the
// caller stops the run.

import { chromium, devices, type BrowserContext, type Page } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { blockReason, isConsentPage, mapsSearchUrl, mapsViewUrl } from './detect.js';
import { extractRaw, rankListings, type Listing, type RawPage } from './parse.js';

export type Device = 'desktop' | 'mobile';
export type SearchMode = 'typed' | 'url';

export interface SearchResult {
  status: 'ok' | 'blocked' | 'parse_error';
  url: string;
  listings: Listing[];
  /** Why: block reason or parse problem. */
  note?: string;
  /** Debug files written for a parse error. */
  debug?: string[];
}

const BLOCKED_TYPES = new Set(['image', 'font', 'media']);

export class MapsBrowser {
  private constructor(
    private readonly ctx: BrowserContext,
    private readonly page: Page,
    private readonly device: Device,
    private readonly debugDir: string,
    private readonly mode: SearchMode,
  ) {}

  static async open(opts: { profileDir: string; debugDir: string; device: Device; headed: boolean; lat: number; lng: number; mode?: SearchMode }): Promise<MapsBrowser> {
    const base = opts.device === 'mobile' ? devices['Pixel 7'] : { viewport: { width: 1366, height: 900 } };
    const ctx = await chromium.launchPersistentContext(opts.profileDir, {
      ...base,
      headless: !opts.headed,
      locale: 'en-IN',
      timezoneId: 'Asia/Kolkata',
      geolocation: { latitude: opts.lat, longitude: opts.lng },
      permissions: ['geolocation'],
    });
    // Save data: no images, fonts, audio/video.
    await ctx.route('**/*', (route) => (BLOCKED_TYPES.has(route.request().resourceType()) ? route.abort() : route.continue()));
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    page.setDefaultTimeout(20_000);
    return new MapsBrowser(ctx, page, opts.device, opts.debugDir, opts.mode ?? 'typed');
  }

  async close(): Promise<void> {
    await this.ctx.close().catch(() => undefined);
  }

  /** Search `keyword` from (lat, lng) and read up to `limit` organic listings. */
  async search(keyword: string, lat: number, lng: number, zoom: number, limit = 20): Promise<SearchResult> {
    const page = this.page;
    await this.ctx.setGeolocation({ latitude: lat, longitude: lng });
    // 'typed' (default): open the map at the point, then type the keyword
    // into the search box, as a person would — Maps then ranks for that
    // map view. 'url': load /maps/search/<kw>/@lat,lng,z directly; on
    // 2026-12-01 Google ignored the @point for that and ranked every grid
    // cell around the same (IP-based?) spot, so it is kept only for checks.
    const url = this.mode === 'url' ? mapsSearchUrl(keyword, lat, lng, zoom) : mapsViewUrl(lat, lng, zoom);
    try {
      await page.goto(url, { waitUntil: 'commit', timeout: 45_000 });
    } catch (err) {
      return { status: 'parse_error', url, listings: [], note: `navigation failed: ${(err as Error).message.split('\n')[0]}`, debug: await this.dump('nav') };
    }

    if (await this.waitForConsent()) {
      // Consent handled — reload on the real Maps page.
      await page.goto(url, { waitUntil: 'commit', timeout: 45_000 }).catch(() => undefined);
    }

    if (this.mode === 'typed') {
      const block = await this.blocked();
      if (block) return { status: 'blocked', url: page.url(), listings: [], note: block };
      if (this.device === 'mobile') await this.dismissAppPrompt();
      const box = page.locator('input[name="q"]').first();
      try {
        await box.waitFor({ state: 'visible', timeout: 25_000 });
        await page.waitForTimeout(800 + Math.round(Math.random() * 1200));
        await box.click({ timeout: 10_000 });
        await box.fill('');
        await box.pressSequentially(keyword, { delay: 60 + Math.round(Math.random() * 80) });
        await page.waitForTimeout(300 + Math.round(Math.random() * 700));
        await box.press('Enter');
      } catch (err) {
        const block2 = await this.blocked();
        if (block2) return { status: 'blocked', url: page.url(), listings: [], note: block2 };
        return { status: 'parse_error', url: page.url(), listings: [], note: `search box: ${(err as Error).message.split('\n')[0]}`, debug: await this.dump('searchbox') };
      }
    }

    // Wait until results, a single place, or a block page shows up.
    const deadline = Date.now() + 25_000;
    let raw: RawPage | null = null;
    while (Date.now() < deadline) {
      const block = await this.blocked();
      if (block) return { status: 'blocked', url: page.url(), listings: [], note: block };
      if (this.device === 'mobile') await this.openMobileList();
      raw = await this.readRaw();
      if (raw.listings.length > 0 || raw.noResults || /\/maps\/place\//.test(page.url())) break;
      await page.waitForTimeout(1000);
    }

    // Only one match: Maps jumps straight to the place page.
    if ((!raw || raw.listings.length === 0) && /\/maps\/place\//.test(page.url())) {
      const name = await page.locator('h1').first().textContent({ timeout: 5000 }).catch(() => null);
      const listings = rankListings([{ name: (name ?? '').trim(), href: page.url(), ratingLabel: null, sponsored: false }], limit);
      return { status: 'ok', url: page.url(), listings, note: 'single_place' };
    }
    if (!raw || (!raw.listings.length && !raw.noResults)) {
      return { status: 'parse_error', url: page.url(), listings: [], note: raw?.hasFeed ? 'feed without listings' : 'no results list found', debug: await this.dump('empty') };
    }

    raw = await this.scrollForMore(raw, limit);
    const block = await this.blocked();
    if (block) return { status: 'blocked', url: page.url(), listings: [], note: block };

    const listings = rankListings(raw.listings, limit);
    const organic = listings.filter((l) => !l.sponsored);
    if (this.device === 'desktop' && organic.length > 0 && organic.every((l) => l.cid === null)) {
      return { status: 'parse_error', url: page.url(), listings, note: 'listings without place links (layout changed?)', debug: await this.dump('nocid') };
    }
    return { status: 'ok', url: page.url(), listings, note: raw.noResults ? 'no_results' : undefined };
  }

  /** Save a screenshot + page HTML so selectors can be fixed. */
  async dump(tag: string): Promise<string[]> {
    await mkdir(this.debugDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const base = join(this.debugDir, `${stamp}-${this.device}-${tag}`);
    const files: string[] = [];
    try {
      await this.page.screenshot({ path: `${base}.png`, fullPage: false });
      files.push(`${base}.png`);
    } catch {
      /* ignore */
    }
    try {
      await writeFile(`${base}.html`, await this.page.content(), 'utf8');
      files.push(`${base}.html`);
    } catch {
      /* ignore */
    }
    return files;
  }

  private async readRaw(): Promise<RawPage> {
    // extractRaw is self-contained, so it can be shipped into the page as source.
    return (await this.page.evaluate(`(${extractRaw.toString()})(document)`).catch(() => ({
      hasFeed: false,
      listings: [],
      endOfList: false,
      noResults: false,
    }))) as RawPage;
  }

  /** Cookie consent: always the most private choice, "Reject all". */
  private async waitForConsent(): Promise<boolean> {
    const page = this.page;
    await page.waitForLoadState('domcontentloaded').catch(() => undefined);
    const onConsent = isConsentPage(page.url());
    const reject = page.getByRole('button', { name: /^reject all$/i }).first();
    const visible = await reject.isVisible().catch(() => false);
    if (!onConsent && !visible) return false;
    if (!visible) throw new Error(`Consent page without a "Reject all" button at ${page.url()} — not proceeding`);
    await reject.click({ timeout: 10_000 });
    await page.waitForURL((u) => !isConsentPage(u.toString()), { timeout: 30_000 }).catch(() => undefined);
    return true;
  }

  private async blocked(): Promise<string | null> {
    const page = this.page;
    const text = (await page.locator('body').innerText({ timeout: 3000 }).catch(() => '')).slice(0, 5000);
    const frameUrls = page.frames().map((f) => f.url());
    return blockReason({ url: page.url(), text, frameUrls });
  }

  /** Mobile web: "Open the Google Maps app?" → "Keep using web". */
  private async dismissAppPrompt(): Promise<void> {
    const keep = this.page.getByRole('button', { name: /keep using web/i }).first();
    if (await keep.isVisible().catch(() => false)) await keep.click({ timeout: 5000 }).catch(() => undefined);
  }

  /** Mobile web: dismiss the app prompt and open the list. */
  private async openMobileList(): Promise<void> {
    const page = this.page;
    await this.dismissAppPrompt();
    const view = page.getByText(/^view list$/i).first();
    if (await view.isVisible().catch(() => false)) {
      await view.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(2000);
    }
  }

  /** Scroll the results list until `limit` organic listings or no more load. */
  private async scrollForMore(raw: RawPage, limit: number): Promise<RawPage> {
    const page = this.page;
    const organicCount = (r: RawPage) => r.listings.filter((l) => !l.sponsored).length;
    let stalls = 0;
    let current = raw;
    while (organicCount(current) < limit && !current.endOfList && stalls < 4) {
      const before = current.listings.length;
      await page
        .evaluate(() => {
          const feed = document.querySelector('div[role="feed"]');
          if (feed) feed.scrollTop = feed.scrollHeight;
          else window.scrollTo(0, document.body.scrollHeight);
        })
        .catch(() => undefined);
      await page.waitForTimeout(1500 + Math.round(Math.random() * 1500));
      current = await this.readRaw();
      stalls = current.listings.length > before ? 0 : stalls + 1;
      if (await this.blocked()) break;
    }
    return current;
  }
}
