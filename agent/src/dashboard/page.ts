/**
 * The dashboard page: the agent shown as a team of characters, each
 * with a drawn head, its duties, what it runs on (AI prompt or code),
 * its settings and live numbers. Server-rendered HTML with a few lines
 * of script for the side panel; every dynamic value is escaped.
 */

import type { ActivityEvent, ActivityKind } from '../activity.js';
import {
  BUILT_IN_RULES,
  LIVE_CHARACTERS,
  PLANNED_CHARACTERS,
  type Character,
  type DashboardView,
  type RunsOn,
  type SettingPlace,
} from './characters.js';
import { characterHead } from './heads.js';

export function escapeHtml(value: unknown): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const RUNS_ON: Record<RunsOn, { label: string; explain: string }> = {
  prompt: {
    label: 'AI prompt',
    explain: 'Runs on an AI model following written instructions. It changes when you change the instructions.',
  },
  code: {
    label: 'Code',
    explain: 'Runs on fixed code. It always does the same thing; changing it needs a developer or a setting.',
  },
  both: {
    label: 'Code + AI',
    explain: 'Runs on fixed code with an AI helper for one job, such as reading voice notes or searching.',
  },
};

const PLACE: Record<SettingPlace, { icon: string; label: string }> = {
  crm: { icon: '✏️', label: 'Change in the CRM: AI Agents → Setup' },
  hostinger: { icon: '🔒', label: 'Locked: set on Hostinger' },
  code: { icon: '🔒', label: 'Locked: built into the code' },
};

const KIND_LABEL: Record<ActivityKind, string> = {
  received: 'New message signal',
  bad_signature: 'Rejected a fake signal',
  turn: 'Started a turn',
  skipped: 'Did not reply',
  replied: 'Replied',
  voice_sent: 'Sent a voice note',
  voice_failed: 'Voice note failed, sent text',
  stale: 'Dropped a reply',
  handed_off: 'Handed to the team',
  brain_failed: 'AI error',
  knowledge_failed: 'Search failed',
  lead_saved: 'Saved lead details',
  lead_failed: 'Could not save lead details',
  silent_check: 'Silent check',
  silent_failed: 'Silent check failed',
  turn_failed: 'Turn failed',
};

function timeAgo(iso: string, now: Date): string {
  const s = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

function eventList(events: ActivityEvent[], now: Date): string {
  if (events.length === 0) return '<p class="muted">Nothing yet since the agent started.</p>';
  return `<ul class="events">${events
    .map(
      (e) =>
        `<li><span class="when">${escapeHtml(timeAgo(e.at, now))}</span><span>${escapeHtml(KIND_LABEL[e.kind])}${
          e.detail ? ` · ${escapeHtml(e.detail)}` : ''
        }${e.chat ? ` <span class="muted">(chat …${escapeHtml(e.chat)})</span>` : ''}</span></li>`,
    )
    .join('')}</ul>`;
}

function card(c: Character, v: DashboardView, step: number | null): string {
  const first = c.status === 'live' ? c.stats(v)[0] : undefined;
  return `<button type="button" class="card ${c.status} ${c.runsOn}" data-open="${escapeHtml(c.id)}">
    ${step ? `<span class="step">${step}</span>` : ''}
    <span class="avatar">${characterHead(c.id, c.name)}</span>
    <span class="name">${escapeHtml(c.name)}${c.status === 'planned' ? ' <span class="tag">Planned</span>' : ''}</span>
    <span class="role">${escapeHtml(c.role)}</span>
    <span class="badge ${c.runsOn}">${escapeHtml(c.runsOnLabel)}</span>
    ${first ? `<span class="stat"><b>${escapeHtml(first.value)}</b> ${escapeHtml(first.label)}</span>` : ''}
  </button>`;
}

function panel(c: Character, v: DashboardView, now: Date): string {
  const settings = c.settings(v);
  const stats = c.stats(v);
  const business = v.overview?.settings.businessPrompt?.trim();
  const parts: string[] = [
    `<header><span class="avatar big ${c.runsOn}">${characterHead(c.id, c.name, 72)}</span><div><h2>${escapeHtml(
      c.name,
    )}</h2><p class="muted">${escapeHtml(c.role)}</p></div><button type="button" class="close" data-close aria-label="Close">×</button></header>`,
    `<section><h3>What I do</h3><p>${escapeHtml(c.explain)}</p><ul>${c
      .duties(v)
      .map((d) => `<li>${escapeHtml(d)}</li>`)
      .join('')}</ul>${
      c.status === 'planned'
        ? '<p class="note">Not built yet. This is a recommended upgrade from the research.</p>'
        : ''
    }</section>`,
    `<section><h3>My skill</h3><p><span class="badge ${c.runsOn}">${escapeHtml(
      RUNS_ON[c.runsOn].label,
    )}</span> ${escapeHtml(c.runsOnLabel)}</p><p class="muted">${escapeHtml(
      RUNS_ON[c.runsOn].explain,
    )}</p><p class="muted"><b>Where I live:</b> ${escapeHtml(c.home)}</p></section>`,
  ];

  if (c.id === 'salesperson') {
    parts.push(`<section><h3>Instructions I follow</h3>
      <div class="layer"><b>🔒 1. Built-in rules (locked, in code)</b><ul>${BUILT_IN_RULES.map(
        (r) => `<li>${escapeHtml(r)}</li>`,
      ).join('')}</ul></div>
      <div class="layer"><b>✏️ 2. Your business prompt (change in the CRM: AI Agents → Setup)</b>${
        business
          ? `<pre>${escapeHtml(business)}</pre>`
          : `<p class="muted">${v.overview ? 'Your business prompt is empty.' : 'Could not load it from the CRM.'}</p>`
      }</div>
      <div class="layer"><b>3. Facts from the Librarian and Memory, fresh every turn</b></div>
    </section>`);
  }

  if (c.status === 'live') {
    parts.push(
      `<section><h3>My settings</h3>${
        settings.length === 0
          ? '<p class="muted">Nothing to set.</p>'
          : `<ul class="rows">${settings
              .map(
                (s) =>
                  `<li><span>${PLACE[s.place].icon} ${escapeHtml(s.label)}</span><span class="right"><b>${escapeHtml(
                    s.value,
                  )}</b><small>${escapeHtml(PLACE[s.place].label)}</small></span></li>`,
              )
              .join('')}</ul>`
      }</section>`,
      `<section><h3>Numbers</h3>${
        stats.length === 0
          ? '<p class="muted">No numbers for this part yet.</p>'
          : `<ul class="rows">${stats
              .map((s) => `<li><span>${escapeHtml(s.label)}</span><b>${escapeHtml(s.value)}</b></li>`)
              .join('')}</ul>`
      }${v.overview?.stats ? '' : '<p class="muted">Numbers from the CRM are unavailable right now (shown as –).</p>'}</section>`,
      `<section><h3>Recent activity</h3>${
        c.activity.length === 0
          ? '<p class="muted">This part has no events of its own.</p>'
          : eventList(v.activity.recent(c.activity), now)
      }</section>`,
    );
  }
  return `<div class="panel" data-panel="${escapeHtml(c.id)}" hidden>${parts.join('')}</div>`;
}

function uptime(startedAt: string, now: Date): string {
  const mins = Math.max(0, Math.round((now.getTime() - new Date(startedAt).getTime()) / 60000));
  if (mins < 60) return `${mins} min`;
  if (mins < 1440) return `${Math.floor(mins / 60)} h ${mins % 60} min`;
  return `${Math.floor(mins / 1440)} days`;
}

export function renderDashboard(v: DashboardView, nonce: string, now = new Date()): string {
  const crm = v.overview?.settings;
  const chips = [
    `<span class="chip ok">🟢 Agent running for ${escapeHtml(uptime(v.activity.startedAt, now))}</span>`,
    v.overview
      ? '<span class="chip ok">CRM connected</span>'
      : '<span class="chip warn">CRM not reachable: CRM numbers and settings are missing</span>',
    crm && !crm.externalMode
      ? '<span class="chip warn">CRM is not in external agent mode: the built-in bot answers, not this agent</span>'
      : '',
    crm && !crm.aiEnabled ? '<span class="chip warn">AI is switched off in the CRM</span>' : '',
    crm && crm.aiEnabled && !crm.autoReplyEnabled
      ? '<span class="chip warn">Auto-reply is switched off in the CRM</span>'
      : '',
    `<span class="chip">${v.activity.count('turn')} turns since start</span>`,
  ]
    .filter(Boolean)
    .join('');

  const route = LIVE_CHARACTERS.filter((c) => c.id !== 'watchman')
    .map((c, i) => card(c, v, i + 1))
    .join('<span class="arrow" aria-hidden="true">→</span>');
  const watchman = LIVE_CHARACTERS.filter((c) => c.id === 'watchman')
    .map((c) => card(c, v, null))
    .join('');
  const plannedCards = PLANNED_CHARACTERS.map((c) => card(c, v, null)).join('');
  const panels = [...LIVE_CHARACTERS, ...PLANNED_CHARACTERS].map((c) => panel(c, v, now)).join('');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>WASenda AI agent · Team</title>
<style nonce="${nonce}">${CSS}</style></head>
<body>
<main>
  <div class="top">
    <div><h1>Your AI sales team</h1>
    <p class="muted">Each character is one part of your WhatsApp AI agent, in the order a message travels. Click a character to see what it does, what it runs on and where to change it.</p></div>
    <a class="refresh" href="">↻ Refresh</a>
  </div>
  <div class="chips">${chips}</div>
  <div class="legend">
    <span><span class="badge prompt">AI prompt</span> thinks, follows written instructions</span>
    <span><span class="badge code">Code</span> fixed rules, always the same</span>
    <span><span class="badge both">Code + AI</span> fixed rules with an AI helper</span>
  </div>
  <h2 class="section">The message route</h2>
  <div class="route">${route}</div>
  <h2 class="section">On its own clock</h2>
  <div class="grid">${watchman}</div>
  <h2 class="section">Coming next (from the research)</h2>
  <div class="grid">${plannedCards}</div>
  <h2 class="section">Latest activity</h2>
  <div class="activity">${eventList(v.activity.recent(undefined, 15), now)}
  <p class="muted small">Kept in memory since the agent started; a redeploy clears it. Only ids and outcomes, never message text.</p></div>
</main>
<div class="backdrop" data-close hidden></div>
<aside class="drawer" aria-live="polite">${panels}</aside>
<script nonce="${nonce}">${SCRIPT}</script>
</body></html>`;
}

const SCRIPT = `
const drawer = document.querySelector('.drawer');
const backdrop = document.querySelector('.backdrop');
function close() {
  drawer.classList.remove('open'); backdrop.hidden = true;
  drawer.querySelectorAll('.panel').forEach(p => p.hidden = true);
}
document.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
  close();
  const p = drawer.querySelector('[data-panel="' + b.dataset.open + '"]');
  if (!p) return;
  p.hidden = false; drawer.classList.add('open'); backdrop.hidden = false; drawer.scrollTop = 0;
}));
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
`;

const CSS = `
:root{--bg:#f7f7fb;--card:#fff;--fg:#111827;--muted:#6b7280;--border:#e5e7eb;--prompt:#7c3aed;--prompt-bg:#ede9fe;--code:#475569;--code-bg:#f1f5f9;--both:#b45309;--both-bg:#fef3c7;--warn-bg:#fef3c7;--warn:#92400e;--ok-bg:#dcfce7;--ok:#166534}
@media (prefers-color-scheme:dark){:root{--bg:#0b0d12;--card:#151821;--fg:#f3f4f6;--muted:#9ca3af;--border:#262b36;--prompt:#c4b5fd;--prompt-bg:#2e1f5e;--code:#cbd5e1;--code-bg:#1f2937;--both:#fcd34d;--both-bg:#3b2a0a;--warn-bg:#3b2a0a;--warn:#fcd34d;--ok-bg:#0f2e1b;--ok:#86efac}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:1200px;margin:0 auto;padding:24px 16px 64px}
h1{margin:0 0 4px;font-size:26px}h2.section{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:28px 0 12px}
.muted{color:var(--muted)}.small{font-size:12px}
.top{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}
.refresh{white-space:nowrap;color:var(--fg);text-decoration:none;border:1px solid var(--border);border-radius:8px;padding:6px 12px;background:var(--card)}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 8px}.chip{font-size:13px;border-radius:999px;padding:4px 12px;background:var(--card);border:1px solid var(--border)}
.chip.ok{background:var(--ok-bg);color:var(--ok);border-color:transparent}.chip.warn{background:var(--warn-bg);color:var(--warn);border-color:transparent}
.legend{display:flex;flex-wrap:wrap;gap:16px;font-size:13px;color:var(--muted);margin-top:8px}
.badge{display:inline-block;font-size:12px;font-weight:600;border-radius:999px;padding:2px 10px;white-space:nowrap}
.badge.prompt{background:var(--prompt-bg);color:var(--prompt)}.badge.code{background:var(--code-bg);color:var(--code)}.badge.both{background:var(--both-bg);color:var(--both)}
.route{display:flex;flex-wrap:wrap;align-items:stretch;gap:8px}.arrow{color:var(--muted);font-size:20px;align-self:center}
.grid{display:flex;flex-wrap:wrap;gap:12px}
.card{position:relative;width:200px;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;padding:16px 12px;border-radius:16px;border:1px solid var(--border);background:var(--card);color:var(--fg);font:inherit;cursor:pointer;transition:transform .15s,box-shadow .15s}
.card:hover{transform:translateY(-2px);box-shadow:0 6px 20px rgba(0,0,0,.08)}.card:focus-visible{outline:3px solid var(--prompt);outline-offset:2px}
.card.prompt{border-color:var(--prompt)}
.card.planned{border-style:dashed;background:transparent}.card.planned .head{filter:grayscale(.7);opacity:.75}
.step{position:absolute;top:10px;left:12px;font-size:12px;font-weight:700;color:var(--muted)}
.avatar{display:flex;border-radius:999px;background:var(--code-bg);padding:4px}.card.prompt .avatar,.avatar.prompt{background:var(--prompt-bg)}.card.both .avatar,.avatar.both{background:var(--both-bg)}
.name{font-weight:700;font-size:16px}.role{font-size:13px;color:var(--muted);min-height:2.6em}
.tag{font-size:11px;font-weight:600;border:1px solid var(--border);border-radius:6px;padding:0 5px;color:var(--muted)}
.stat{font-size:12px;color:var(--muted)}.stat b{color:var(--fg);font-size:14px}
.activity{background:var(--card);border:1px solid var(--border);border-radius:16px;padding:8px 16px}
.events{list-style:none;margin:0;padding:0}.events li{display:flex;gap:12px;padding:6px 0;border-bottom:1px solid var(--border);font-size:14px}.events li:last-child{border-bottom:0}
.when{color:var(--muted);min-width:80px;font-size:13px}
.backdrop{position:fixed;inset:0;background:rgba(0,0,0,.35)}
.drawer{position:fixed;top:0;right:0;height:100%;width:min(460px,100%);background:var(--card);border-left:1px solid var(--border);overflow-y:auto;transform:translateX(100%);transition:transform .2s;box-shadow:-8px 0 30px rgba(0,0,0,.15)}
.drawer.open{transform:none}
.panel header{display:flex;gap:12px;align-items:center;padding:16px 20px;border-bottom:1px solid var(--border)}.panel h2{margin:0;font-size:20px}.panel header p{margin:0}
.close{margin-left:auto;font-size:26px;line-height:1;background:none;border:0;color:var(--muted);cursor:pointer}
.panel section{padding:14px 20px;border-bottom:1px solid var(--border)}.panel h3{margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.panel ul{margin:6px 0;padding-left:20px}.panel p{margin:6px 0}
.rows{list-style:none;padding:0!important}.rows li{display:flex;justify-content:space-between;gap:12px;padding:5px 0;font-size:14px}
.right{text-align:right}.right small{display:block;color:var(--muted);font-size:11px}
.layer{border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:8px;font-size:13px}
pre{white-space:pre-wrap;font:12px/1.5 ui-monospace,Consolas,monospace;max-height:320px;overflow:auto;background:var(--bg);padding:8px;border-radius:8px}
.note{border:1px dashed var(--border);border-radius:8px;padding:8px 10px;font-size:13px;color:var(--muted)}
@media (max-width:640px){.arrow{display:none}.card{width:calc(50% - 6px)}.route{gap:12px}.top{flex-direction:column}}
`;
