import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { DashboardAuth } from './dashboard/auth.js';
import type { FormTokens } from './dashboard/csrf.js';
import { verifySignature } from './signature.js';

const MAX_BODY_BYTES = 64 * 1024;
const SEEN_LIMIT = 2000;

export interface ServerDeps {
  webhookSecret: string;
  /** Called once per verified, de-duplicated `message.received`. */
  onMessageReceived: (conversationId: string) => void;
  health: () => Record<string, unknown>;
  log: (line: string, extra?: Record<string, unknown>) => void;
  /** The password-protected /dashboard page; absent = page off (404). */
  dashboard?: {
    auth: DashboardAuth;
    /** Full HTML; `nonce` must be put on its <style> and <script>.
     *  `notice` is the result code of the last form post (or null). */
    render: (nonce: string, notice: string | null) => Promise<string>;
    /** Signed tokens every dashboard form must send back. */
    forms?: FormTokens;
    /** The SEO Researcher's dashboard actions; absent when it is off. */
    seo?: {
      /** Start "Research a link"; returns a notice code. */
      research: (link: string, depth: 'quick' | 'deep') => string;
      /** Approve / Discard a report waiting for review; returns a notice code. */
      decide: (reportId: string, approve: boolean) => Promise<string>;
      /** A dashboard research PDF, or null. */
      pdf: (jobId: string) => Buffer | null;
    };
  };
}

/** The visitor's address: the last hop the host's proxy added, or the
 *  socket. Used only to slow down password guessing. */
function clientAddress(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  const list = (Array.isArray(forwarded) ? forwarded.join(',') : forwarded ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list[list.length - 1] ?? req.socket.remoteAddress ?? 'unknown';
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * HTTP surface:
 *   GET  /health          → liveness for Hostinger
 *   POST /webhooks/wacrm  → CRM event deliveries (HMAC-verified)
 *   GET  /dashboard       → the team view (username + password)
 *   POST /dashboard/seo/research, /dashboard/seo/decide → its buttons
 *   GET  /dashboard/seo/pdf?id=… → a "Research a link" PDF
 */
export function createAgentServer(deps: ServerDeps): Server {
  // Delivery ids already handled, so a re-sent event can't trigger a
  // second turn. Bounded: oldest ids drop off first.
  const seen = new Set<string>();
  const remember = (id: string) => {
    seen.add(id);
    if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value as string);
  };

  return createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const path = (req.url ?? '/').split('?')[0];

    try {
      if (req.method === 'GET' && (path === '/health' || path === '/')) {
        return send(200, { ok: true, ...deps.health() });
      }

      const dash = deps.dashboard;
      if (path === '/dashboard' || path === '/dashboard/' || path.startsWith('/dashboard/seo/')) {
        if (!dash) return send(404, { error: 'not found' });
        const auth = dash.auth.check(clientAddress(req), req.headers.authorization);
        if (auth === 'locked') {
          return send(429, { error: 'too many wrong passwords; try again in 15 minutes' });
        }
        if (auth === 'denied') {
          res.writeHead(401, {
            'WWW-Authenticate': 'Basic realm="WASenda agent", charset="UTF-8"',
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          return res.end('Sign in with the dashboard username and password.');
        }
      }

      if (dash && req.method === 'GET' && (path === '/dashboard' || path === '/dashboard/')) {
        const notice = new URL(req.url ?? '/', 'http://x').searchParams.get('n');
        const nonce = randomBytes(16).toString('base64');
        const html = await dash.render(nonce, notice && /^[a-z_]{1,32}$/.test(notice) ? notice : null);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'X-Robots-Tag': 'noindex, nofollow',
        });
        return res.end(html);
      }

      if (dash?.seo && req.method === 'GET' && path === '/dashboard/seo/pdf') {
        const id = new URL(req.url ?? '/', 'http://x').searchParams.get('id') ?? '';
        const pdf = /^m\d{1,6}$/.test(id) ? dash.seo.pdf(id) : null;
        if (!pdf) return send(404, { error: 'not found' });
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="google-check-${id}.pdf"`,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        return res.end(pdf);
      }

      if (dash?.seo && req.method === 'POST' && (path === '/dashboard/seo/research' || path === '/dashboard/seo/decide')) {
        const back = (code: string) => {
          res.writeHead(303, { Location: `/dashboard?n=${code}#seo`, 'Cache-Control': 'no-store' });
          res.end();
        };
        // Browser Basic auth is sent automatically, so refuse posts from
        // other sites and require this page's own form token.
        const site = req.headers['sec-fetch-site'];
        if (site && site !== 'same-origin' && site !== 'none') return send(403, { error: 'cross-site form' });
        const raw = await readBody(req);
        if (raw === null) return send(413, { error: 'body too large' });
        const form = new URLSearchParams(raw);
        if (!dash.forms?.check(form.get('token'))) return back('bad_token');
        if (path === '/dashboard/seo/research') {
          const depth = form.get('depth') === 'deep' ? 'deep' : 'quick';
          return back(dash.seo.research(form.get('link') ?? '', depth));
        }
        const id = form.get('id') ?? '';
        if (!/^[0-9a-f-]{36}$/i.test(id)) return back('not_found');
        return back(await dash.seo.decide(id, form.get('approve') === '1'));
      }

      if (req.method === 'POST' && path === '/webhooks/wacrm') {
        const raw = await readBody(req);
        if (raw === null) return send(413, { error: 'body too large' });

        const signature = req.headers['x-wacrm-signature'];
        if (!verifySignature(typeof signature === 'string' ? signature : undefined, raw, deps.webhookSecret)) {
          deps.log('rejected webhook: bad signature');
          return send(401, { error: 'invalid signature' });
        }

        let event: { id?: string; event?: string; data?: { conversation_id?: string } };
        try {
          event = JSON.parse(raw);
        } catch {
          return send(400, { error: 'invalid JSON' });
        }

        if (event.id) {
          if (seen.has(event.id)) return send(200, { ok: true, duplicate: true });
          remember(event.id);
        }
        if (event.event === 'message.received' && event.data?.conversation_id) {
          deps.onMessageReceived(event.data.conversation_id);
        }
        // Acknowledge fast; the turn runs after the debounce.
        return send(200, { ok: true });
      }

      send(404, { error: 'not found' });
    } catch (err) {
      deps.log('request failed', { error: String(err) });
      if (!res.headersSent) send(500, { error: 'internal error' });
    }
  });
}
