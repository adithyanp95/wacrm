import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Username + password check for the dashboard (HTTP Basic auth: the
 * browser shows its own sign-in box and remembers it for the tab).
 * Compared in constant time; after MAX_FAILURES wrong tries an address
 * is locked out for LOCK_MS.
 */

export const MAX_FAILURES = 5;
export const LOCK_MS = 15 * 60_000;
const TRACKED_ADDRESSES = 1000;

export type AuthResult = 'ok' | 'denied' | 'locked';

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest();

function sameText(a: string, b: string): boolean {
  // Hash first so both buffers have the same length.
  return timingSafeEqual(digest(a), digest(b));
}

/** The user and password from an `Authorization: Basic …` header. */
export function parseBasicAuth(header: string | undefined): { user: string; password: string } | null {
  if (!header?.startsWith('Basic ')) return null;
  const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) return null;
  return { user: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

export class DashboardAuth {
  private readonly failures = new Map<string, { count: number; lockedUntil: number }>();

  constructor(
    private readonly login: { user: string; password: string },
    private readonly now: () => number = Date.now,
  ) {}

  check(address: string, header: string | undefined): AuthResult {
    const entry = this.failures.get(address);
    if (entry && entry.lockedUntil > this.now()) return 'locked';

    const given = parseBasicAuth(header);
    // Always compare both, so a wrong user name takes as long as a wrong password.
    const userOk = sameText(given?.user ?? '', this.login.user);
    const passwordOk = sameText(given?.password ?? '', this.login.password);
    if (given && userOk && passwordOk) {
      this.failures.delete(address);
      return 'ok';
    }
    // A request without credentials is the browser asking for the
    // sign-in box, not a wrong guess.
    if (given) this.fail(address);
    return 'denied';
  }

  private fail(address: string): void {
    const entry = this.failures.get(address) ?? { count: 0, lockedUntil: 0 };
    entry.count++;
    if (entry.count >= MAX_FAILURES) {
      entry.lockedUntil = this.now() + LOCK_MS;
      entry.count = 0;
    }
    this.failures.delete(address);
    this.failures.set(address, entry);
    if (this.failures.size > TRACKED_ADDRESSES) {
      this.failures.delete(this.failures.keys().next().value as string);
    }
  }
}
