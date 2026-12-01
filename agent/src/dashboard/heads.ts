/**
 * A drawn head for each character on the dashboard: one shared face
 * with a skin tone, hair and an accessory that shows the job
 * (headphones for the Listener, a cap and badge for the Supervisor…).
 * Plain inline SVG, no images or external files.
 */

interface Look {
  skin: string;
  shirt: string;
  hair: string;
  /** Hair drawn on top of the head (before accessories). */
  hairShape: 'short' | 'side' | 'curly' | 'bun' | 'long' | 'none';
  eyes?: 'open' | 'closed';
  /** Extra SVG drawn last (the job accessory). */
  extra?: string;
  /** Extra SVG drawn before the head (e.g. a ponytail behind it). */
  behind?: string;
}

const SHOULDERS = (shirt: string) =>
  `<path d="M14 100 Q16 80 50 80 Q84 80 86 100 Z" fill="${shirt}"/>`;

const HAIR: Record<Look['hairShape'], (c: string) => string> = {
  short: (c) => `<path d="M23 50 Q22 22 50 21 Q78 22 77 50 Q72 34 50 33 Q28 34 23 50 Z" fill="${c}"/>`,
  side: (c) => `<path d="M23 50 Q21 20 52 20 Q79 22 77 48 Q70 30 44 32 Q30 36 23 50 Z" fill="${c}"/>`,
  curly: (c) =>
    `<g fill="${c}"><circle cx="30" cy="34" r="9"/><circle cx="42" cy="26" r="10"/><circle cx="56" cy="25" r="10"/><circle cx="69" cy="32" r="9"/><circle cx="25" cy="45" r="6"/><circle cx="75" cy="44" r="6"/></g>`,
  bun: (c) =>
    `<g fill="${c}"><circle cx="50" cy="19" r="10"/><path d="M23 50 Q22 24 50 23 Q78 24 77 50 Q72 35 50 34 Q28 35 23 50 Z"/></g>`,
  long: (c) => `<path d="M22 66 Q16 22 50 21 Q84 22 78 66 Q76 40 50 34 Q24 40 22 66 Z" fill="${c}"/>`,
  none: () => '',
};

function face(look: Look): string {
  const eyes =
    look.eyes === 'closed'
      ? `<path d="M36 53 Q40 57 44 53 M56 53 Q60 57 64 53" stroke="#1f2937" stroke-width="2.4" fill="none" stroke-linecap="round"/>`
      : `<circle cx="40" cy="53" r="3.2" fill="#1f2937"/><circle cx="60" cy="53" r="3.2" fill="#1f2937"/>`;
  return [
    look.behind ?? '',
    SHOULDERS(look.shirt),
    `<rect x="43" y="70" width="14" height="12" rx="5" fill="${look.skin}"/>`,
    `<circle cx="22.5" cy="55" r="5.5" fill="${look.skin}"/><circle cx="77.5" cy="55" r="5.5" fill="${look.skin}"/>`,
    `<circle cx="50" cy="51" r="27" fill="${look.skin}"/>`,
    HAIR[look.hairShape](look.hair),
    eyes,
    `<circle cx="35" cy="62" r="4" fill="#f87171" opacity="0.3"/><circle cx="65" cy="62" r="4" fill="#f87171" opacity="0.3"/>`,
    `<path d="M42 64 Q50 71 58 64" stroke="#7c2d12" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
    look.extra ?? '',
  ].join('');
}

const LOOKS: Record<string, Look> = {
  listener: {
    skin: '#f2c9a0',
    shirt: '#0ea5e9',
    hair: '#3b2a20',
    hairShape: 'short',
    extra:
      `<path d="M21 52 Q21 17 50 17 Q79 17 79 52" stroke="#334155" stroke-width="5" fill="none"/>` +
      `<rect x="13" y="45" width="12" height="18" rx="5" fill="#334155"/><rect x="75" y="45" width="12" height="18" rx="5" fill="#334155"/>`,
  },
  patience: {
    skin: '#e0ac7e',
    shirt: '#14b8a6',
    hair: '#1f2937',
    hairShape: 'none',
    eyes: 'closed',
    extra:
      `<path d="M23 46 Q24 20 50 19 Q76 20 77 46 Z" fill="#0f766e"/><rect x="21" y="42" width="58" height="8" rx="4" fill="#115e59"/>` +
      `<g transform="translate(80 10)"><path d="M0 0 H14 L7 11 L14 22 H0 L7 11 Z" fill="#fde68a" stroke="#92400e" stroke-width="1.6"/></g>`,
  },
  supervisor: {
    skin: '#c68b59',
    shirt: '#1e3a8a',
    hair: '#111827',
    hairShape: 'short',
    extra:
      `<path d="M22 40 Q24 14 50 14 Q76 14 78 40 Z" fill="#1e3a8a"/><path d="M18 40 H82 Q80 47 50 47 Q20 47 18 40 Z" fill="#172554"/>` +
      `<path d="M50 20 L57 24 V31 Q57 36 50 38 Q43 36 43 31 V24 Z" fill="#fbbf24"/>`,
  },
  memory: {
    skin: '#f5d0b5',
    shirt: '#64748b',
    hair: '#cbd5e1',
    hairShape: 'side',
    extra:
      `<circle cx="40" cy="53" r="8" fill="none" stroke="#1f2937" stroke-width="2.2"/><circle cx="60" cy="53" r="8" fill="none" stroke="#1f2937" stroke-width="2.2"/><path d="M48 53 H52" stroke="#1f2937" stroke-width="2.2"/>`,
  },
  librarian: {
    skin: '#8d5524',
    shirt: '#a16207',
    hair: '#2d1b12',
    hairShape: 'bun',
    extra:
      `<path d="M31 50 L47 50 L45 57 L33 57 Z M53 50 L69 50 L67 57 L55 57 Z" fill="none" stroke="#fde68a" stroke-width="2.2" stroke-linejoin="round"/>` +
      `<path d="M58 8 L44 26" stroke="#f59e0b" stroke-width="3" stroke-linecap="round"/>`,
  },
  salesperson: {
    skin: '#f1c27d',
    shirt: '#f8fafc',
    hair: '#4b2e1f',
    hairShape: 'side',
    extra:
      `<path d="M50 80 L45 86 L50 100 L55 86 Z" fill="#7c3aed"/><path d="M44 80 L50 85 L56 80" fill="none" stroke="#cbd5e1" stroke-width="2"/>` +
      `<path d="M84 12 L87 20 L95 23 L87 26 L84 34 L81 26 L73 23 L81 20 Z" fill="#8b5cf6"/>`,
  },
  messenger: {
    skin: '#d9a066',
    shirt: '#f97316',
    hair: '#3b2a20',
    hairShape: 'short',
    extra:
      `<path d="M24 42 Q26 18 50 18 Q74 18 76 42 Z" fill="#ea580c"/><path d="M60 40 H90 Q88 46 72 46 H60 Z" fill="#c2410c"/>` +
      `<path d="M8 22 L30 13 L22 33 L19 25 Z" fill="#e0f2fe" stroke="#0369a1" stroke-width="1.6" stroke-linejoin="round"/>`,
  },
  voice: {
    skin: '#c68642',
    shirt: '#14b8a6',
    hair: '#1f2937',
    hairShape: 'bun',
    extra:
      `<path d="M74 60 Q84 62 86 72" stroke="#1f2937" stroke-width="2.2" fill="none"/><rect x="83" y="70" width="8" height="12" rx="4" fill="#0f766e"/>` +
      `<path d="M6 30 Q10 24 6 18 M12 34 Q19 24 12 14" stroke="#14b8a6" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
  },
  handoff: {
    skin: '#e8b98a',
    shirt: '#ec4899',
    hair: '#6b4226',
    hairShape: 'curly',
    extra:
      `<g fill="#e8b98a" stroke="#b45309" stroke-width="1.2"><rect x="80" y="58" width="13" height="16" rx="5"/><rect x="80" y="46" width="3.6" height="14" rx="1.8"/><rect x="84.5" y="44" width="3.6" height="16" rx="1.8"/><rect x="89" y="47" width="3.6" height="13" rx="1.8"/></g>`,
  },
  secretary: {
    skin: '#f3d3b6',
    shirt: '#10b981',
    hair: '#a0522d',
    hairShape: 'side',
    behind: `<path d="M72 34 Q92 44 84 74 Q80 60 70 50 Z" fill="#a0522d"/>`,
    extra:
      `<path d="M23 48 Q23 20 50 20 Q77 20 77 48" stroke="#1f2937" stroke-width="3.2" fill="none"/><rect x="17" y="46" width="9" height="14" rx="4" fill="#1f2937"/>` +
      `<path d="M22 60 Q26 70 40 68" stroke="#1f2937" stroke-width="2.2" fill="none"/><circle cx="41" cy="68" r="2.6" fill="#1f2937"/>`,
  },
  seo_researcher: {
    skin: '#d9a37a',
    shirt: '#0b6e4f',
    hair: '#2b1d14',
    hairShape: 'side',
    // Round glasses and a magnifying glass held up beside the face.
    extra:
      `<g fill="none" stroke="#1f2937" stroke-width="2"><circle cx="40" cy="53" r="7"/><circle cx="60" cy="53" r="7"/><path d="M47 53 H53"/></g>` +
      `<circle cx="80" cy="72" r="9" fill="#e0f2fe" stroke="#475569" stroke-width="3"/>` +
      `<path d="M74 79 L66 90" stroke="#475569" stroke-width="4" stroke-linecap="round"/>`,
  },
  watchman: {
    skin: '#bf8a5a',
    shirt: '#334155',
    hair: '#111827',
    hairShape: 'short',
    extra:
      `<path d="M23 38 Q25 16 50 16 Q75 16 77 38 Z" fill="#111827"/><path d="M50 38 H84 Q82 44 66 44 H50 Z" fill="#000"/>` +
      `<rect x="22" y="35" width="56" height="5" fill="#fbbf24"/>` +
      `<path d="M39 63 Q50 58 61 63 Q55 66 50 63.5 Q45 66 39 63 Z" fill="#3b2a20"/>`,
  },
  recorder: {
    skin: '#f2c9a0',
    shirt: '#475569',
    hair: '#1f2937',
    hairShape: 'short',
    extra:
      `<ellipse cx="44" cy="25" rx="26" ry="9" fill="#b91c1c"/><circle cx="44" cy="15" r="3" fill="#b91c1c"/>` +
      `<path d="M80 40 L86 66" stroke="#1e40af" stroke-width="3.4" stroke-linecap="round"/>`,
  },
  version_keeper: {
    skin: '#e0ac7e',
    shirt: '#475569',
    hair: '#e5e7eb',
    hairShape: 'curly',
    extra:
      `<circle cx="60" cy="53" r="8" fill="none" stroke="#a16207" stroke-width="2.4"/><path d="M68 55 Q74 66 70 78" stroke="#a16207" stroke-width="1.4" fill="none"/>`,
  },
  examiner: {
    skin: '#c68b59',
    shirt: '#475569',
    hair: '#111827',
    hairShape: 'short',
    extra:
      `<path d="M50 10 L84 22 L50 34 L16 22 Z" fill="#111827"/><path d="M30 27 V36 Q50 44 70 36 V27" fill="#1f2937"/><path d="M80 23 V38" stroke="#fbbf24" stroke-width="2"/><circle cx="80" cy="40" r="3" fill="#fbbf24"/>`,
  },
  fact_checker: {
    skin: '#f5d0b5',
    shirt: '#475569',
    hair: '#78350f',
    hairShape: 'side',
    extra:
      `<circle cx="61" cy="53" r="11" fill="#e0f2fe" fill-opacity="0.45" stroke="#334155" stroke-width="3"/><path d="M69 61 L82 76" stroke="#334155" stroke-width="5" stroke-linecap="round"/>`,
  },
  follow_up: {
    skin: '#d9a066',
    shirt: '#475569',
    hair: '#3b2a20',
    hairShape: 'long',
    extra:
      `<g transform="translate(76 8)"><path d="M3 18 Q3 4 10 4 Q17 4 17 18 L20 21 H0 Z" fill="#facc15" stroke="#a16207" stroke-width="1.4"/><circle cx="10" cy="23" r="2.6" fill="#a16207"/></g>`,
  },
  stage_coach: {
    skin: '#8d5524',
    shirt: '#475569',
    hair: '#111827',
    hairShape: 'none',
    extra:
      `<path d="M23 44 Q24 18 50 18 Q76 18 77 44 Z" fill="#dc2626"/><path d="M50 42 H86 Q84 48 68 48 H50 Z" fill="#991b1b"/>` +
      `<path d="M40 82 Q50 92 60 82" stroke="#e5e7eb" stroke-width="1.6" fill="none"/><rect x="56" y="88" width="10" height="6" rx="2" fill="#9ca3af"/>`,
  },
};

/** The character's head as an inline SVG string. */
export function characterHead(id: string, name: string, size = 80): string {
  const look = LOOKS[id] ?? { skin: '#d6d3d1', shirt: '#78716c', hair: '#57534e', hairShape: 'short' as const };
  return `<svg class="head" width="${size}" height="${size}" viewBox="0 0 100 100" role="img" aria-label="${name}">${face(look)}</svg>`;
}

export const HEAD_IDS = Object.keys(LOOKS);
