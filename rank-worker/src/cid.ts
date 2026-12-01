// Google Maps place links carry the listing's feature id in their `data=`
// part: `!1s0x3ba65b5aa1e21c3d:0x5d2fd4aae4bb9e59`. The second hex number
// is the CID (Google's numeric customer id) — the key that links rank
// worker results to Serper (`cid`) and Places (`mapsUri ?cid=`).
// Search-result links also carry the Places API id after `!19s`.

/** Decode `0x…:0x…` (or a whole place URL containing `!1s0x…:0x…`) to a decimal CID. */
export function cidFromHref(href: string): string | null {
  let text = href;
  try {
    text = decodeURIComponent(href);
  } catch {
    /* keep as is */
  }
  const m = /(?:^|!1s)0x[0-9a-f]+:0x([0-9a-f]+)(?=$|[!?&#/])/i.exec(text);
  if (!m) return null;
  try {
    return BigInt(`0x${m[1]}`).toString(10);
  } catch {
    return null;
  }
}

/** Places API id (`ChIJ…`) from a place link's `!19s` part, when present. */
export function placeIdFromHref(href: string): string | null {
  let text = href;
  try {
    text = decodeURIComponent(href);
  } catch {
    /* keep as is */
  }
  const m = /!19s([A-Za-z0-9_-]{10,})(?=$|[!?&#])/.exec(text);
  return m ? m[1] : null;
}
