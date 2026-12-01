// SEO Researcher: a quick look at the business's homepage — the basics a
// customer (and Google) notices first. Not a full site audit.
//
// The URL comes from a lead or their Google profile, so the fetch is
// guarded like the CRM's webhook delivery (src/lib/webhooks/ssrf.ts):
// every hop's host must resolve only to public addresses, redirects are
// followed by hand, and the body is capped. DNS rebinding between the
// check and the connect is a known residual risk.

import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const BLOCKED = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) BLOCKED.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 127], ['64:ff9b::', 96], ['100::', 64], ['2001::', 32], ['2001:db8::', 32],
  ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) BLOCKED.addSubnet(net, bits, 'ipv6');

/** True when the address is loopback, private, link-local or otherwise not public. */
export function isBlockedIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 0) return true;
  // IPv4-mapped IPv6 (::ffff:…): no real website answers with one; treat as blocked.
  if (v === 6 && /^(0{0,4}:){0,5}:?ffff:/i.test(ip.replace(/^::/, '0::'))) return true;
  return BLOCKED.check(ip, v === 4 ? 'ipv4' : 'ipv6');
}

export type Resolver = (host: string) => Promise<string[]>;
const dnsResolve: Resolver = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

/** Throws unless `url` is http(s) on the default port and its host resolves only to public addresses. */
export async function assertPublicUrl(url: URL, resolve: Resolver = dnsResolve): Promise<void> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only http and https websites');
  if (url.port && url.port !== '80' && url.port !== '443') throw new Error('Unusual port');
  if (url.username || url.password) throw new Error('Credentials in URL');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [host] : await resolve(host);
  if (!addrs.length || addrs.some(isBlockedIp)) throw new Error('Website address is not public');
}

export interface WebsiteCheck {
  url: string;
  /** Final address after redirects. */
  finalUrl: string | null;
  reachable: boolean;
  https: boolean;
  status: number | null;
  loadMs: number | null;
  title: string | null;
  description: string | null;
  h1: string | null;
  /** Has a mobile viewport tag (looks right on a phone). */
  mobileViewport: boolean;
  /** Has LocalBusiness-type structured data. */
  localSchema: boolean;
  /** The profile's phone number appears on the page. */
  phoneOnPage: boolean | null;
  /** PageSpeed Insights mobile performance 0–100, when available. */
  mobileSpeed: number | null;
  error: string | null;
}

const MAX_BYTES = 1_500_000;
const MAX_HOPS = 5;

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, MAX_BYTES));
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function metaContent(html: string, name: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const n = /\b(?:name|property)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (n?.toLowerCase() !== name) continue;
    const c = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (c !== undefined) return decodeEntities(c) || null;
  }
  return null;
}

const LOCAL_TYPES =
  /"@type"\s*:\s*\[?\s*"(LocalBusiness|Organization|Store|HealthAndBeautyBusiness|DaySpa|BeautySalon|MovingCompany|HomeAndConstructionBusiness|ProfessionalService|MedicalBusiness|Dentist|Restaurant|AutoRepair|[A-Za-z]*Business)"/;

/** Read the page basics out of the homepage HTML. */
export function parseHomepage(html: string, phone: string | null): Pick<
  WebsiteCheck,
  'title' | 'description' | 'h1' | 'mobileViewport' | 'localSchema' | 'phoneOnPage'
> {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  const digits = (phone ?? '').replace(/\D/g, '').slice(-10);
  const pageDigits = html.replace(/<[^>]+>/g, ' ').replace(/[\s\-().+]/g, '');
  return {
    title: title ? decodeEntities(title) || null : null,
    description: metaContent(html, 'description'),
    h1: h1 ? decodeEntities(h1.replace(/<[^>]+>/g, ' ')).slice(0, 200) || null : null,
    mobileViewport: metaContent(html, 'viewport')?.includes('width=device-width') ?? false,
    localSchema: /application\/ld\+json/i.test(html) && LOCAL_TYPES.test(html),
    phoneOnPage: digits.length === 10 ? pageDigits.includes(digits) : null,
  };
}

/** PageSpeed Insights mobile performance score (0–100), or null. */
export async function pageSpeedMobile(
  url: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<number | null> {
  const api =
    'https://www.googleapis.com/pagespeedonline/v5/runPagespeed' +
    `?url=${encodeURIComponent(url)}&strategy=mobile&category=performance&key=${encodeURIComponent(apiKey)}`;
  const res = await fetchImpl(api, { signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`PageSpeed HTTP ${res.status}`);
  const body = (await res.json()) as { lighthouseResult?: { categories?: { performance?: { score?: number } } } };
  const score = body.lighthouseResult?.categories?.performance?.score;
  return typeof score === 'number' ? Math.round(score * 100) : null;
}

/** Fetch the homepage (guarded) and check the basics. Never throws. */
export async function checkWebsite(
  raw: string,
  opts: {
    phone?: string | null;
    fetchImpl?: typeof fetch;
    resolve?: Resolver;
    now?: () => number;
    /** Google key with the PageSpeed Insights API enabled; skipped when absent. */
    pageSpeedKey?: string | null;
  } = {},
): Promise<WebsiteCheck> {
  const doFetch = opts.fetchImpl ?? fetch;
  const now = opts.now ?? Date.now;
  const out: WebsiteCheck = {
    url: raw,
    finalUrl: null,
    reachable: false,
    https: false,
    status: null,
    loadMs: null,
    title: null,
    description: null,
    h1: null,
    mobileViewport: false,
    localSchema: false,
    phoneOnPage: null,
    mobileSpeed: null,
    error: null,
  };
  try {
    let url = new URL(raw);
    const started = now();
    let res: Response | null = null;
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      await assertPublicUrl(url, opts.resolve);
      res = await doFetch(url, {
        redirect: 'manual',
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; WASendaSiteCheck/1.0)', accept: 'text/html' },
        signal: AbortSignal.timeout(15_000),
      });
      const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!loc) break;
      await res.body?.cancel().catch(() => {});
      url = new URL(loc, url);
      if (hop === MAX_HOPS) throw new Error('Too many redirects');
    }
    out.loadMs = now() - started;
    out.status = res!.status;
    out.finalUrl = url.toString();
    out.https = url.protocol === 'https:';
    out.reachable = res!.ok;
    if (res!.ok) Object.assign(out, parseHomepage(await readCapped(res!), opts.phone ?? null));
    else await res!.body?.cancel().catch(() => {});
  } catch (err) {
    out.error = err instanceof Error ? err.message : String(err);
  }
  if (out.reachable && opts.pageSpeedKey) {
    out.mobileSpeed = await pageSpeedMobile(out.finalUrl ?? raw, opts.pageSpeedKey, doFetch).catch(() => null);
  }
  return out;
}
