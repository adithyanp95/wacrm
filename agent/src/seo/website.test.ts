import { describe, expect, it, vi } from 'vitest';
import { assertPublicUrl, checkWebsite, isBlockedIp, parseHomepage } from './website.js';

const HTML = `<!doctype html><html><head><title>Lavish Spa &amp; Salon</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Best spa in Calicut">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"DaySpa","name":"Lavish"}</script>
</head><body><h1>Relax <b>here</b></h1><p>Call +91 98470 12345</p></body></html>`;

describe('website check', () => {
  it('blocks private and special addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.1', '::1', 'fd00::1', '::ffff:127.0.0.1', 'nonsense']) {
      expect(isBlockedIp(ip)).toBe(true);
    }
    expect(isBlockedIp('8.8.8.8')).toBe(false);
    expect(isBlockedIp('2606:4700::1111')).toBe(false);
  });

  it('refuses hosts that resolve inside the network', async () => {
    await expect(assertPublicUrl(new URL('http://intranet.example'), async () => ['10.0.0.5'])).rejects.toThrow(/not public/);
    await expect(assertPublicUrl(new URL('http://x.example:8080'), async () => ['8.8.8.8'])).rejects.toThrow(/port/);
    await expect(assertPublicUrl(new URL('https://x.example'), async () => ['8.8.8.8'])).resolves.toBeUndefined();
  });

  it('reads the page basics', () => {
    expect(parseHomepage(HTML, '098470 12345')).toEqual({
      title: 'Lavish Spa & Salon',
      description: 'Best spa in Calicut',
      h1: 'Relax here',
      mobileViewport: true,
      localSchema: true,
      phoneOnPage: true,
    });
    expect(parseHomepage('<title>x</title>', '9999999999')).toMatchObject({ mobileViewport: false, phoneOnPage: false });
  });

  it('follows redirects with the guard on every hop', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: 'https://www.lavish.in/' } }))
      .mockResolvedValueOnce(new Response(HTML, { status: 200 }));
    const resolve = vi.fn(async () => ['8.8.8.8']);
    const r = await checkWebsite('http://lavish.in', { fetchImpl: fetchImpl as unknown as typeof fetch, resolve, phone: '9847012345' });
    expect(r).toMatchObject({ reachable: true, https: true, finalUrl: 'https://www.lavish.in/', phoneOnPage: true, error: null });
    expect(resolve).toHaveBeenCalledTimes(2);

    const toPrivate = vi.fn().mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } }));
    const blocked = await checkWebsite('https://lavish.in', { fetchImpl: toPrivate as unknown as typeof fetch, resolve });
    expect(blocked).toMatchObject({ reachable: false, error: 'Website address is not public' });
  });
});
