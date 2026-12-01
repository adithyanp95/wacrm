import { describe, expect, it, vi } from 'vitest';
import {
  cidFromMapsUri,
  isAllowedMapsHost,
  isMapsLink,
  isShortMapsLink,
  normalizeWebsite,
  parseMapsUrl,
  resolveMapsLink,
  siteHost,
} from './links.js';

const PLACE_URL =
  'https://www.google.com/maps/place/Smile+Dental+Clinic/@10.0159,76.3419,17z/data=!3m1!4b1!4m6!3m5!1s0x3b080d5a1f2b6b3d:0xff!8m2!3d10.0161!4d76.3425!16s%2Fg%2F11abc';

describe('isMapsLink', () => {
  it.each([
    'https://maps.app.goo.gl/AbCd123',
    'maps.app.goo.gl/AbCd123',
    'https://goo.gl/maps/xyz',
    'https://g.page/smile-dental',
    PLACE_URL,
    'https://maps.google.com/?cid=12345',
    'https://www.google.co.in/maps/place/X',
    'https://share.google/wdjUVONRNin8KoE0K',
  ])('accepts %s', (url) => expect(isMapsLink(url)).toBe(true));

  it.each(['https://share.google/', 'https://goo.gl/abc','https://example.com/maps/place/x', 'https://www.google.com/search?q=x', 'not a url', ''])(
    'rejects %s',
    (url) => expect(isMapsLink(url)).toBe(false),
  );

  it('knows short links', () => {
    expect(isShortMapsLink('https://maps.app.goo.gl/x')).toBe(true);
    expect(isShortMapsLink(PLACE_URL)).toBe(false);
  });
});

describe('parseMapsUrl', () => {
  it('reads name, exact pin and cid from a place URL', () => {
    expect(parseMapsUrl(PLACE_URL)).toEqual({
      name: 'Smile Dental Clinic',
      lat: 10.0161,
      lng: 76.3425,
      exactPin: true,
      cid: '255',
      placeId: null,
    });
  });

  it('falls back to the map centre when there is no pin', () => {
    const info = parseMapsUrl('https://www.google.com/maps/place/Caf%C3%A9+One/@9.98,76.28,15z');
    expect(info).toMatchObject({ name: 'Café One', lat: 9.98, lng: 76.28, exactPin: false });
  });

  it('reads ?cid= and place ids', () => {
    expect(parseMapsUrl('https://maps.google.com/?cid=1234567890').cid).toBe('1234567890');
    const search = parseMapsUrl(
      'https://www.google.com/maps/search/?api=1&query=Smile+Dental&query_place_id=ChIJabcdefghijklmnop',
    );
    expect(search).toMatchObject({ name: 'Smile Dental', placeId: 'ChIJabcdefghijklmnop' });
  });

  it('treats q=lat,lng as a point, not a name', () => {
    expect(parseMapsUrl('https://maps.google.com/maps?q=10.5,76.2')).toMatchObject({
      name: null,
      lat: 10.5,
      lng: 76.2,
      exactPin: true,
    });
  });

  it('ignores impossible coordinates', () => {
    expect(parseMapsUrl('https://www.google.com/maps/place/X/@200,500,15z').lat).toBeNull();
  });

  it('returns empty info for junk', () => {
    expect(parseMapsUrl('')).toMatchObject({ name: null, lat: null, cid: null });
  });
});

function redirect(location: string, status = 302): Response {
  return new Response(null, { status, headers: { location } });
}

describe('resolveMapsLink', () => {
  it('returns long links unchanged without fetching', async () => {
    const fetchImpl = vi.fn();
    await expect(resolveMapsLink(PLACE_URL, { fetchImpl })).resolves.toBe(PLACE_URL);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('follows a short link to the Maps URL', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(redirect(PLACE_URL));
    await expect(resolveMapsLink('https://maps.app.goo.gl/x', { fetchImpl })).resolves.toBe(PLACE_URL);
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
  });

  it('unwraps a consent page', async () => {
    const consent = `https://consent.google.com/m?continue=${encodeURIComponent(PLACE_URL)}`;
    const fetchImpl = vi.fn().mockResolvedValueOnce(redirect(consent));
    await expect(resolveMapsLink('https://maps.app.goo.gl/x', { fetchImpl })).resolves.toBe(PLACE_URL);
  });

  it('refuses redirects to non-Google sites', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(redirect('https://evil.example/maps'));
    await expect(resolveMapsLink('https://maps.app.goo.gl/x', { fetchImpl })).rejects.toThrow(/unexpected site/);
  });

  it('finds the target inside a 200 page', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(`<a href="${PLACE_URL.replace(/&/g, '&amp;')}">x</a>`, { status: 200 }));
    await expect(resolveMapsLink('https://maps.app.goo.gl/x', { fetchImpl })).resolves.toBe(PLACE_URL);
  });

  it('follows a share.google link through /share.google to the search URL', async () => {
    const search = 'https://www.google.com/search?kgmid=/g/11ltwsgz67&q=Lavish+Wellness+Spa+%26+Salon';
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(redirect('https://www.google.com/share.google?q=wdjUVONRNin8KoE0K'))
      .mockResolvedValueOnce(redirect(search, 301));
    const resolved = await resolveMapsLink('https://share.google/wdjUVONRNin8KoE0K', { fetchImpl });
    expect(resolved).toBe(search);
    expect(isMapsLink(resolved)).toBe(true);
    expect(parseMapsUrl(resolved)).toMatchObject({ name: 'Lavish Wellness Spa & Salon', lat: null, cid: null });
  });

  it('gives up after too many hops', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => redirect('https://goo.gl/maps/again'));
    await expect(resolveMapsLink('https://goo.gl/maps/x', { fetchImpl, maxHops: 3 })).rejects.toThrow(/too many/);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});

describe('websites', () => {
  it('normalizes', () => {
    expect(normalizeWebsite('example.com')).toBe('https://example.com/');
    expect(normalizeWebsite('http://Example.com/a#x')).toBe('http://example.com/a');
    expect(normalizeWebsite('ftp://example.com')).toBeNull();
    expect(normalizeWebsite('localhost')).toBeNull();
  });

  it('compares hosts without www', () => {
    expect(siteHost('https://www.Example.com/x')).toBe('example.com');
    expect(siteHost(null)).toBeNull();
  });

  it('reads the cid from googleMapsUri', () => {
    expect(cidFromMapsUri('https://maps.google.com/?cid=987')).toBe('987');
    expect(cidFromMapsUri('https://maps.google.com/')).toBeNull();
  });

  it('allows only Google hosts for redirects', () => {
    expect(isAllowedMapsHost('www.google.co.in')).toBe(true);
    expect(isAllowedMapsHost('maps.app.goo.gl')).toBe(true);
    expect(isAllowedMapsHost('google.com.evil.example')).toBe(false);
  });
});
