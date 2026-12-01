// Small HTML grid for a rank-worker run.

import type { WorkerRun } from './run.js';

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

function rankColour(rank: number | null, status: string): string {
  if (status !== 'ok') return '#9e9e9e';
  if (rank === null) return '#c62828';
  if (rank <= 3) return '#2e7d32';
  if (rank <= 10) return '#f9a825';
  return '#ef6c00';
}

export function renderHtml(run: WorkerRun): string {
  const { size } = run.grid;
  const targetId = run.target.cid;
  const cell = (c: WorkerRun['cells'][number]) => {
    const organic = c.listings.filter((l) => !l.sponsored).slice(0, 3);
    const label = c.status === 'ok' ? (c.mapsRank ?? '20+') : c.status.replace('_', ' ');
    return `<div class="cell"><div class="rank" style="background:${rankColour(c.mapsRank, c.status)}">${esc(label)}</div>
<ol>${organic.map((l) => `<li${targetId && l.cid === targetId ? ' class="self"' : ''}>${esc(l.name)}</li>`).join('')}</ol>
<div class="meta">${esc(c.lat)}, ${esc(c.lng)}${c.ads.length ? ` · ads: ${c.ads.map(esc).join(', ')}` : ''}${c.note ? ` · ${esc(c.note)}` : ''}</div></div>`;
  };
  const s = run.summary;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Rank worker — ${esc(run.target.name ?? run.keyword)}</title>
<style>body{font:14px/1.4 system-ui,sans-serif;max-width:1000px;margin:0 auto;padding:16px;color:#222}
.grid{display:grid;gap:6px;grid-template-columns:repeat(${size},1fr)}.cell{border:1px solid #ddd;border-radius:8px;padding:8px;font-size:12px}
.rank{color:#fff;font-weight:700;font-size:18px;border-radius:6px;text-align:center;padding:4px}
ol{margin:6px 0;padding-left:18px}li.self{font-weight:700}.meta{color:#666}</style></head><body>
<h1>${esc(run.target.name ?? 'Rank grid')} — “${esc(run.keyword)}”</h1>
<p>Real Google Maps searches (${esc(run.device)}, zoom ${esc(run.zoom)}, ${size}×${size} grid, ${esc(run.grid.spacingKm)} km apart). North row first.
Status <b>${esc(run.status)}</b>${run.note ? ` (${esc(run.note)})` : ''}.</p>
<p>Found in ${s.found}/${s.total} cells · top 3 in ${s.inTop3} · average rank ${s.averageRank ?? '–'} · parse errors ${s.parseErrors} · blocked ${s.blocked} · skipped ${s.skipped} · ${run.searches} searches in ${run.durationS} s</p>
<div class="grid">${run.cells.map(cell).join('')}</div>
<p class="meta">Started ${esc(run.startedAt)} · finished ${esc(run.finishedAt)}</p></body></html>`;
}

export function slugify(text: string): string {
  return (
    text
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'run'
  );
}
