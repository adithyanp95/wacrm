// Local pacing state: a daily search cap and a cooldown after Google
// shows a CAPTCHA / "unusual traffic" page. Kept in rank-worker/state.json
// (git-ignored). Days are counted in India time (Asia/Kolkata).

import { readFile, writeFile, rename } from 'node:fs/promises';

export const DAILY_CAP = 150;
export const COOLDOWN_HOURS = 6;

export interface WorkerState {
  /** YYYY-MM-DD in Asia/Kolkata that `searches` counts. */
  day: string;
  searches: number;
  /** ISO time until which no search may start, or null. */
  cooldownUntil: string | null;
  lastBlock: { at: string; url: string; reason: string } | null;
}

export function emptyState(now: Date): WorkerState {
  return { day: istDay(now), searches: 0, cooldownUntil: null, lastBlock: null };
}

/** Calendar day in India for `now`, e.g. "2026-12-01". */
export function istDay(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Roll the counter over at midnight IST. */
export function forToday(state: WorkerState, now: Date): WorkerState {
  const day = istDay(now);
  return state.day === day ? state : { ...state, day, searches: 0 };
}

export type Gate = { ok: true; left: number } | { ok: false; reason: 'cooldown' | 'daily_cap'; until?: string; message: string };

/** May another search start now? */
export function checkGate(state: WorkerState, now: Date, cap = DAILY_CAP): Gate {
  const s = forToday(state, now);
  if (s.cooldownUntil && new Date(s.cooldownUntil).getTime() > now.getTime()) {
    return { ok: false, reason: 'cooldown', until: s.cooldownUntil, message: `Cooling down after a Google block until ${s.cooldownUntil}` };
  }
  if (s.searches >= cap) {
    return { ok: false, reason: 'daily_cap', message: `Daily cap of ${cap} searches reached for ${s.day}` };
  }
  return { ok: true, left: cap - s.searches };
}

/** Count one search (call before it starts, so a crash still counts it). */
export function recordSearch(state: WorkerState, now: Date): WorkerState {
  const s = forToday(state, now);
  return { ...s, searches: s.searches + 1 };
}

/** Google blocked us: no searches for `hours`. */
export function recordBlock(state: WorkerState, now: Date, url: string, reason: string, hours = COOLDOWN_HOURS): WorkerState {
  const s = forToday(state, now);
  return {
    ...s,
    cooldownUntil: new Date(now.getTime() + hours * 3600_000).toISOString(),
    lastBlock: { at: now.toISOString(), url, reason },
  };
}

export async function loadState(path: string, now: Date): Promise<WorkerState> {
  try {
    const raw = JSON.parse(await readFile(path, 'utf8')) as Partial<WorkerState>;
    return forToday(
      {
        day: typeof raw.day === 'string' ? raw.day : istDay(now),
        searches: Number.isFinite(raw.searches) ? Number(raw.searches) : 0,
        cooldownUntil: typeof raw.cooldownUntil === 'string' ? raw.cooldownUntil : null,
        lastBlock: raw.lastBlock ?? null,
      },
      now,
    );
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return emptyState(now);
    // A corrupt file must not silently reset the cap or a cooldown.
    throw new Error(`Cannot read ${path}: ${(err as Error).message}. Fix or delete it by hand.`);
  }
}

export async function saveState(path: string, state: WorkerState): Promise<void> {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2), 'utf8');
  await rename(tmp, path);
}

/** Random pause between searches, 15–45 s by default. */
export function pauseMs(random: () => number = Math.random, minS = 15, maxS = 45): number {
  return Math.round((minS + random() * (maxS - minS)) * 1000);
}
