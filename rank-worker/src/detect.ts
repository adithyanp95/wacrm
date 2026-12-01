// Recognise pages that are not search results: Google's CAPTCHA /
// "unusual traffic" block, and the cookie-consent interstitial.

export interface PageSignals {
  url: string;
  /** Visible text of the page (may be truncated). */
  text: string;
  /** src of every iframe on the page. */
  frameUrls: string[];
}

/** Why the page is a block page, or null when it isn't one. */
export function blockReason(p: PageSignals): string | null {
  let path = '';
  try {
    path = new URL(p.url).pathname;
  } catch {
    /* ignore */
  }
  if (path.startsWith('/sorry/') || /\/sorry\/index/.test(p.url)) return 'sorry_page';
  if (p.frameUrls.some((u) => /recaptcha|\/sorry\//i.test(u))) return 'recaptcha_frame';
  if (/unusual traffic from your computer network|our systems have detected unusual traffic/i.test(p.text)) return 'unusual_traffic_text';
  if (/i'?m not a robot/i.test(p.text) && /captcha/i.test(p.text + p.frameUrls.join(' '))) return 'captcha_text';
  return null;
}

export function isConsentPage(url: string): boolean {
  try {
    return /^consent\.google\./i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function mapsSearchUrl(keyword: string, lat: number, lng: number, zoom: number): string {
  return `https://www.google.com/maps/search/${encodeURIComponent(keyword)}/@${lat},${lng},${zoom}z?hl=en&gl=in`;
}

/** The bare map at a point, before any search (the search is then typed into the box). */
export function mapsViewUrl(lat: number, lng: number, zoom: number): string {
  return `https://www.google.com/maps/@${lat},${lng},${zoom}z?hl=en&gl=in`;
}
