// SEO Researcher: understand the links a lead shares — a Google Maps /
// Business Profile link or a website — well enough to find the business
// in the Places API.
//
// Maps links come in many shapes: short share links (maps.app.goo.gl,
// goo.gl/maps, g.page), full place URLs with the pin in the `data=`
// part, `?cid=` links, and search links with a place id. Short links are
// resolved by following redirects, but only between Google hosts.

/** What a Maps URL tells us about the place (any part may be missing). */
export interface MapsLinkInfo {
  /** Business name from `/maps/place/<name>/` or `?q=`. */
  name: string | null;
  /** The place's own pin when present (`!3d…!4d…`), else the map centre (`@lat,lng`). */
  lat: number | null;
  lng: number | null;
  /** True when lat/lng are the pin, false when only the map centre. */
  exactPin: boolean;
  /** Google's numeric customer id (decimal string). */
  cid: string | null;
  /** Places API id (`ChIJ…`) when the link carries one. */
  placeId: string | null;
}

// `share.google` is the newer "Share" link from a business profile in
// Google Search/Maps; it redirects to a Google Search URL with the name.
const SHORT_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl', 'g.page', 'g.co', 'share.google']);

/** Still a hop of the share redirect chain, not the destination. */
function isShareHop(url: URL): boolean {
  return SHORT_HOSTS.has(url.hostname.toLowerCase()) || (isGoogleHost(url.hostname) && url.pathname === '/share.google');
}

function parseUrl(raw: string): URL | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

/** google.com, google.co.in, maps.google.com, www.google.de … */
function isGoogleHost(host: string): boolean {
  return /(^|\.)google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/i.test(host);
}

/** Hosts a Maps share link may redirect through (and only these). */
export function isAllowedMapsHost(host: string): boolean {
  const h = host.toLowerCase();
  return SHORT_HOSTS.has(h) || isGoogleHost(h);
}

/** Is this a Google Maps / Business Profile link (short or long)? */
export function isMapsLink(raw: string): boolean {
  const url = parseUrl(raw);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  if (host === 'maps.app.goo.gl' || host === 'g.page') return true;
  if (host === 'share.google') return url.pathname.length > 1;
  if (host === 'goo.gl') return url.pathname.startsWith('/maps');
  if (!isGoogleHost(host)) return false;
  // A Google Search result for one business (what share.google opens).
  if (url.pathname === '/search') return url.searchParams.has('kgmid') && url.searchParams.has('q');
  return host.startsWith('maps.') || url.pathname.startsWith('/maps') || url.searchParams.has('cid');
}

/** Is this a short link that must be resolved before parsing? */
export function isShortMapsLink(raw: string): boolean {
  const url = parseUrl(raw);
  return !!url && SHORT_HOSTS.has(url.hostname.toLowerCase());
}

function decodeName(segment: string): string | null {
  try {
    const name = decodeURIComponent(segment.replace(/\+/g, ' ')).replace(/\s+/g, ' ').trim();
    return name || null;
  } catch {
    return null;
  }
}

function num(value: string | undefined): number | null {
  if (value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function validCoords(lat: number | null, lng: number | null): boolean {
  return lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/** `0x3b080d…:0x5d3c…` → decimal CID from the second half. */
function cidFromFeatureId(featureId: string): string | null {
  const m = /^0x[0-9a-f]+:0x([0-9a-f]+)$/i.exec(featureId);
  if (!m) return null;
  try {
    return BigInt(`0x${m[1]}`).toString(10);
  } catch {
    return null;
  }
}

/** Read everything useful from a (long) Google Maps URL. */
export function parseMapsUrl(raw: string): MapsLinkInfo {
  const info: MapsLinkInfo = { name: null, lat: null, lng: null, exactPin: false, cid: null, placeId: null };
  const url = parseUrl(raw);
  if (!url) return info;

  // The full href keeps `!` and `@` as typed; decode once for matching.
  let href = url.href;
  try {
    href = decodeURIComponent(href);
  } catch {
    /* keep as is */
  }

  const place = /\/maps\/place\/([^/@?]+)/.exec(url.pathname);
  if (place) info.name = decodeName(place[1]);

  // The pin: …!3d10.0159!4d76.3419…
  const pin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(href);
  if (pin && validCoords(num(pin[1]), num(pin[2]))) {
    info.lat = num(pin[1]);
    info.lng = num(pin[2]);
    info.exactPin = true;
  } else {
    const centre = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(href);
    if (centre && validCoords(num(centre[1]), num(centre[2]))) {
      info.lat = num(centre[1]);
      info.lng = num(centre[2]);
    }
  }

  const feature = /!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i.exec(href);
  if (feature) info.cid = cidFromFeatureId(feature[1]);
  const cidParam = url.searchParams.get('cid');
  if (!info.cid && cidParam && /^\d+$/.test(cidParam)) info.cid = cidParam;

  const placeIdParam = url.searchParams.get('query_place_id') ?? url.searchParams.get('place_id');
  if (placeIdParam && /^[A-Za-z0-9_-]{10,}$/.test(placeIdParam)) info.placeId = placeIdParam;
  else {
    const inData = /!1s(ChIJ[A-Za-z0-9_-]+)/.exec(href);
    if (inData) info.placeId = inData[1];
  }

  if (!info.name) {
    const q = url.searchParams.get('q') ?? url.searchParams.get('query');
    if (q) {
      // `q=10.01,76.34` is a point, not a name.
      const asPoint = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(q);
      if (asPoint) {
        if (info.lat === null && validCoords(num(asPoint[1]), num(asPoint[2]))) {
          info.lat = num(asPoint[1]);
          info.lng = num(asPoint[2]);
          info.exactPin = true;
        }
      } else {
        info.name = decodeName(q);
      }
    }
  }
  return info;
}

/** A Google consent page wraps the real URL in `continue=`. */
function unwrapConsent(url: URL): URL {
  if (url.hostname.toLowerCase() === 'consent.google.com') {
    const next = parseUrl(url.searchParams.get('continue') ?? '');
    if (next) return next;
  }
  return url;
}

/**
 * Follow a short Maps share link to the full Maps URL. Only follows
 * redirects between Google hosts (never to an arbitrary site) and gives
 * up after `maxHops`. Returns the input unchanged when it isn't short.
 */
export async function resolveMapsLink(
  raw: string,
  opts: { fetchImpl?: typeof fetch; maxHops?: number; timeoutMs?: number } = {},
): Promise<string> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  let url = parseUrl(raw);
  if (!url) throw new Error('Not a valid link');
  if (!isShareHop(url)) return url.href;

  for (let hop = 0; hop < (opts.maxHops ?? 5); hop++) {
    if (url.protocol !== 'https:' || !isAllowedMapsHost(url.hostname)) {
      throw new Error(`Maps link went to an unexpected site (${url.hostname})`);
    }
    const res = await fetchImpl(url.href, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; seo-researcher)' },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
    });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      const next = unwrapConsent(new URL(location, url));
      if (!isShareHop(next)) {
        if (!isAllowedMapsHost(next.hostname)) {
          throw new Error(`Maps link went to an unexpected site (${next.hostname})`);
        }
        return next.href;
      }
      url = next;
      continue;
    }
    // Some short links answer 200 with the target inside the page.
    const body = res.ok ? await res.text() : '';
    const inPage = /https:\/\/(?:www\.)?google\.[a-z.]+\/maps\/[^"'\s<>\\]+/i.exec(body);
    if (inPage) return inPage[0].replace(/&amp;/g, '&');
    throw new Error(`Could not open the Maps link (HTTP ${res.status})`);
  }
  throw new Error('Maps link redirected too many times');
}

/** `example.com/` → `https://example.com/` (null when not a website URL). */
export function normalizeWebsite(raw: string): string | null {
  const url = parseUrl(raw);
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return null;
  if (!url.hostname.includes('.')) return null;
  url.hash = '';
  return url.href;
}

/** Host without `www.`, lower-case — for matching a site to a profile. */
export function siteHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const url = parseUrl(raw);
  return url ? url.hostname.toLowerCase().replace(/^www\./, '') : null;
}

/** CID from a Places `googleMapsUri` (`https://maps.google.com/?cid=123`). */
export function cidFromMapsUri(uri: string | null | undefined): string | null {
  if (!uri) return null;
  const url = parseUrl(uri);
  const cid = url?.searchParams.get('cid');
  return cid && /^\d+$/.test(cid) ? cid : null;
}

// Hosts that are never the lead's own website. Social profiles:
const SOCIAL = /(^|\.)(wa\.me|whatsapp\.com|instagram\.com|facebook\.com|fb\.com|youtube\.com|youtu\.be|x\.com|twitter\.com|linkedin\.com|t\.me)$/i;
// Sites a lead mentions but doesn't own: booking, food and shopping
// platforms, directories, link hubs, and email providers (an address
// like name@gmail.com contains "gmail.com").
const PLATFORM =
  /(^|\.)(booking\.com|airbnb\.(com|co\.in)|makemytrip\.com|goibibo\.com|agoda\.com|tripadvisor\.(com|in)|expedia\.(com|co\.in)|trivago\.(com|in)|oyorooms\.com|zomato\.com|swiggy\.com|justdial\.com|sulekha\.com|indiamart\.com|tradeindia\.com|amazon\.(com|in)|flipkart\.com|meesho\.com|myntra\.com|practo\.com|urbancompany\.com|olx\.in|quikr\.com|magicbricks\.com|99acres\.com|housing\.com|nobroker\.in|linktr\.ee|gmail\.com|googlemail\.com|yahoo\.(com|co\.in)|outlook\.com|hotmail\.com|live\.com|icloud\.com|rediffmail\.com)$/i;

/** Could this host be the lead's own website (not social, Google, or a platform)? */
export function couldBeOwnSite(host: string): boolean {
  return !SOCIAL.test(host) && !PLATFORM.test(host) && !/(^|\.)google\.[a-z.]+$|goo\.gl$|share\.google$/i.test(host);
}
