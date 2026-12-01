// SEO Researcher, phase 0: a one-file HTML view of a probe result, for
// checking the rank grid by eye against Google Maps on a phone.

import type { ProbeResult } from './probe.js';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Only http(s) links are rendered as links. */
function link(href: string | null, text: string): string {
  if (!href || !/^https?:\/\//i.test(href)) return esc(text);
  return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
}

function rankClass(rank: number | null): string {
  if (rank === null) return 'none';
  if (rank <= 3) return 'top';
  if (rank <= 10) return 'mid';
  return 'low';
}

function row(label: string, value: string): string {
  return `<tr><th>${esc(label)}</th><td>${value}</td></tr>`;
}

export function renderProbeHtml(r: ProbeResult): string {
  const p = r.place;
  const size = r.grid.size;

  const grids = r.keywords
    .map((k) => {
      const cells = k.cells
        .map(
          (c) => `<div class="cell ${rankClass(c.rank)}">
  <div class="rank">${c.rank === null ? '20+' : `#${c.rank}`}</div>
  <div class="coord">${link(`https://www.google.com/maps/search/${encodeURIComponent(k.keyword)}/@${c.lat},${c.lng},15z`, `${c.lat}, ${c.lng}`)}</div>
  <ol>${c.top.map((t) => `<li${t.id === p.id ? ' class="self"' : ''}>${esc(t.name ?? t.id)}</li>`).join('')}</ol>
</div>`,
        )
        .join('');
      const s = k.summary;
      return `<section>
<h2>“${esc(k.keyword)}”</h2>
<p class="sum">Found in ${s.found}/${s.total} spots · top 3 in ${s.inTop3}/${s.total} · average rank ${s.averageRank ?? '–'}</p>
<div class="grid" style="grid-template-columns:repeat(${size},1fr)">${cells}</div>
</section>`;
    })
    .join('');

  const comps = r.competitors.length
    ? `<table class="comp"><tr><th>Business</th><th>Rating</th><th>Reviews</th><th>Photos</th><th>Website</th><th>Distance</th></tr>
<tr class="self"><td>${link(p.mapsUri, p.name ?? 'This business')} (them)</td><td>${esc(p.rating ?? '–')}</td><td>${esc(p.reviews ?? 0)}</td><td>${esc(p.photos >= 10 ? '10+' : p.photos)}</td><td>${p.website ? 'yes' : 'no'}</td><td>–</td></tr>
${r.competitors
  .map(
    (c) =>
      `<tr><td>${link(c.mapsUri, c.name ?? c.id)}<br><small>${esc(c.category ?? '')} · ${esc(c.keywords.join(', '))}</small></td><td>${esc(c.rating ?? '–')}</td><td>${esc(c.reviews ?? 0)}</td><td>${esc(c.photos === null ? '–' : c.photos >= 10 ? '10+' : c.photos)}</td><td>${c.website ? link(c.website, 'yes') : 'no'}</td><td>${esc(c.distanceKm ?? '–')} km</td></tr>`,
  )
  .join('')}</table>`
    : '<p>No competitors found.</p>';

  const reviews = p.latestReviews.length
    ? `<ul>${p.latestReviews.map((v) => `<li>${esc(v.rating ?? '–')}★ · ${esc(v.when ?? '')} — ${esc(v.text)}</li>`).join('')}</ul>`
    : '<p>None returned.</p>';

  const costs = Object.entries(r.cost.calls)
    .map(([sku, n]) => `${esc(sku)} × ${esc(n)}`)
    .join(' · ');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Places probe — ${esc(p.name ?? p.id)}</title>
<style>
body{font:15px/1.45 system-ui,sans-serif;margin:0 auto;max-width:960px;padding:16px;color:#1d1d1f}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:24px 0 4px}
table{border-collapse:collapse;width:100%;margin:8px 0}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e5e5e5;vertical-align:top}
th{width:150px;color:#555;font-weight:600}.comp th{width:auto}
.grid{display:grid;gap:6px}.cell{border-radius:8px;padding:8px;font-size:12px;border:1px solid #ddd}
.cell .rank{font-size:20px;font-weight:700}.cell ol{margin:4px 0 0;padding-left:16px}.cell .coord{color:#555}
.top{background:#e3f6e8}.mid{background:#fff6d6}.low{background:#fde5e1}.none{background:#eee}
li.self,tr.self td{font-weight:700}.warn{background:#fff6d6;padding:8px 12px;border-radius:8px}
.sum{color:#555;margin:0 0 8px}small{color:#666}
</style></head><body>
<h1>${link(p.mapsUri, p.name ?? p.id)}</h1>
<p>${esc(p.category ?? '')} · ${esc(p.address ?? '')}</p>
${r.warnings.map((w) => `<p class="warn">${esc(w)}</p>`).join('')}
<h2>Profile from Places API</h2>
<table>
${row('Matched by', esc(r.matchedBy))}
${row('Rating', `${esc(p.rating ?? '–')} (${esc(p.reviews ?? 0)} reviews)`)}
${row('Photos', esc(p.photos >= 10 ? '10 or more (API shows max 10)' : p.photos))}
${row('Website', p.website ? link(p.website, p.website) : 'none on profile')}
${row('Phone', esc(p.phone ?? 'none'))}
${row('Status', esc(p.status ?? '–'))}
${row('Area', esc(p.area ?? '–'))}
${row('Types', esc(p.types.join(', ')))}
${row('Description', esc(p.description ?? 'none'))}
${row('Hours', p.hours.length ? p.hours.map(esc).join('<br>') : 'none')}
${row('Pin', `${esc(p.lat)}, ${esc(p.lng)}`)}
</table>
<h2>Reviews Google returned (max 5)</h2>
${reviews}
<h2>Rank grid</h2>
<p class="sum">${size}×${size} points, ${esc(r.grid.spacingKm)} km apart, centred on the business (middle cell). Each cell: its rank and the top 3 at that spot. Green = top 3, yellow = 4–10, red = 11–20, grey = not in top 20. Tap a cell's coordinates to open the same search in Google Maps at that spot and compare.</p>
${grids || '<p>No grid run.</p>'}
<h2>Top competitors</h2>
${comps}
<h2>Cost of this probe</h2>
<p>${costs || 'no billed calls'} — about $${esc(r.cost.estimateUsd.toFixed(3))} at list price (before Google's monthly free allowance). Took ${esc((r.tookMs / 1000).toFixed(1))} s.</p>
</body></html>`;
}
