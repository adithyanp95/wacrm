import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkGate, emptyState, istDay, loadState, pauseMs, recordBlock, recordSearch, saveState } from '../src/state.js';

const at = (iso: string) => new Date(iso);

describe('daily cap', () => {
  it('counts searches and stops at the cap', () => {
    const now = at('2026-12-01T06:00:00Z');
    let s = emptyState(now);
    for (let i = 0; i < 150; i++) {
      expect(checkGate(s, now).ok).toBe(true);
      s = recordSearch(s, now);
    }
    const gate = checkGate(s, now);
    expect(gate.ok).toBe(false);
    if (!gate.ok) expect(gate.reason).toBe('daily_cap');
  });

  it('resets at midnight India time, not UTC', () => {
    // 18:29 UTC = 23:59 IST on 1 Dec; 18:31 UTC = 00:01 IST on 2 Dec.
    expect(istDay(at('2026-12-01T18:29:00Z'))).toBe('2026-12-01');
    expect(istDay(at('2026-12-01T18:31:00Z'))).toBe('2026-12-02');
    const s = { ...emptyState(at('2026-12-01T10:00:00Z')), searches: 150 };
    expect(checkGate(s, at('2026-12-01T18:29:00Z')).ok).toBe(false);
    expect(checkGate(s, at('2026-12-01T18:31:00Z')).ok).toBe(true);
  });

  it('honours a custom cap', () => {
    const now = at('2026-12-01T06:00:00Z');
    expect(checkGate(recordSearch(emptyState(now), now), now, 1).ok).toBe(false);
  });
});

describe('cooldown', () => {
  it('blocks for 6 hours after a CAPTCHA, then allows again', () => {
    const t0 = at('2026-12-01T06:00:00Z');
    const s = recordBlock(emptyState(t0), t0, 'https://www.google.com/sorry/index', 'sorry_page');
    expect(s.cooldownUntil).toBe('2026-12-01T12:00:00.000Z');
    expect(s.lastBlock?.reason).toBe('sorry_page');
    const during = checkGate(s, at('2026-12-01T11:59:00Z'));
    expect(during.ok).toBe(false);
    if (!during.ok) expect(during.reason).toBe('cooldown');
    expect(checkGate(s, at('2026-12-01T12:00:01Z')).ok).toBe(true);
  });

  it('survives the day rollover', () => {
    const t0 = at('2026-12-01T16:00:00Z'); // 21:30 IST
    const s = recordBlock(emptyState(t0), t0, 'u', 'r');
    expect(checkGate(s, at('2026-12-01T19:00:00Z')).ok).toBe(false); // next IST day, still cooling down
  });
});

describe('state file', () => {
  it('round-trips and starts empty when missing', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'rw-')), 'state.json');
    const now = at('2026-12-01T06:00:00Z');
    expect(await loadState(path, now)).toEqual(emptyState(now));
    const s = recordBlock(recordSearch(emptyState(now), now), now, 'u', 'r');
    await saveState(path, s);
    expect(await loadState(path, now)).toEqual(s);
  });

  it('refuses a corrupt file instead of resetting the cap', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'rw-')), 'state.json');
    writeFileSync(path, '{not json');
    await expect(loadState(path, new Date())).rejects.toThrow(/Cannot read/);
  });
});

describe('pauseMs', () => {
  it('stays within 15–45 s', () => {
    expect(pauseMs(() => 0)).toBe(15_000);
    expect(pauseMs(() => 0.999999)).toBeLessThanOrEqual(45_000);
    expect(pauseMs(() => 0.5)).toBe(30_000);
  });
});
