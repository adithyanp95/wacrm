/**
 * Form tokens for the dashboard's buttons (Research a link, Approve,
 * Discard). The dashboard uses browser Basic auth, which a browser
 * sends on its own, so another site could otherwise post a form here
 * while the owner is signed in. Each page carries a signed, timed token
 * that a POST must send back; the signing key is random per start, so a
 * redeploy simply asks for a page refresh.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const VALID_MS = 2 * 3_600_000;

export class FormTokens {
  private readonly key = randomBytes(32);

  constructor(private readonly now: () => number = Date.now) {}

  private sign(issued: string): string {
    return createHmac('sha256', this.key).update(`dashboard-form:${issued}`).digest('base64url');
  }

  issue(): string {
    const issued = String(this.now());
    return `${issued}.${this.sign(issued)}`;
  }

  check(token: unknown): boolean {
    if (typeof token !== 'string') return false;
    const [issued, mac] = token.split('.');
    if (!issued || !mac || !/^\d+$/.test(issued)) return false;
    const age = this.now() - Number(issued);
    if (age < 0 || age > VALID_MS) return false;
    const want = Buffer.from(this.sign(issued));
    const got = Buffer.from(mac);
    return want.length === got.length && timingSafeEqual(want, got);
  }
}
