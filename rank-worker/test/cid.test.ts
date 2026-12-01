import { describe, expect, it } from 'vitest';
import { cidFromHref, placeIdFromHref } from '../src/cid.js';

const HREF =
  'https://www.google.com/maps/place/Top+Ten+Massage+Center+And+Spa/data=!4m7!3m6!1s0x3ba65b5aa1e21c3d:0x5d2fd4aae4bb9e59!8m2!3d11.2698608!4d75.8266118!16s%2Fg%2F11xycrbvpx!19sChIJPRzioVpbpjsRWZ675KrUL10?authuser=0&hl=en&rclk=1';

describe('cidFromHref', () => {
  it('decodes the second hex number of !1s0x…:0x… as a decimal BigInt', () => {
    expect(cidFromHref(HREF)).toBe(BigInt('0x5d2fd4aae4bb9e59').toString());
    expect(cidFromHref(HREF)).toBe('6714819399879728729');
  });

  it('handles CIDs above 2^63 without precision loss', () => {
    // Lavish Wellness Spa & Salon: maps.google.com/?cid=9572544303205532181
    const hex = BigInt('9572544303205532181').toString(16);
    expect(cidFromHref(`https://www.google.com/maps/place/x/data=!4m7!3m6!1s0x3ba659d07c0dbf23:0x${hex}!8m2`)).toBe('9572544303205532181');
  });

  it('accepts a bare feature id and URL-encoded colons', () => {
    expect(cidFromHref('0x3ba65b5aa1e21c3d:0x5d2fd4aae4bb9e59')).toBe('6714819399879728729');
    expect(cidFromHref('https://www.google.com/maps/place/x/data=!1s0x3ba65b5aa1e21c3d%3A0x5d2fd4aae4bb9e59!8m2')).toBe('6714819399879728729');
  });

  it('returns null when there is no feature id', () => {
    expect(cidFromHref('https://www.google.com/maps/search/spa/@11,75,13z')).toBeNull();
    expect(cidFromHref('/aclk?sa=L&ai=xyz')).toBeNull();
    expect(cidFromHref('')).toBeNull();
  });
});

describe('placeIdFromHref', () => {
  it('reads the Places id after !19s', () => {
    expect(placeIdFromHref(HREF)).toBe('ChIJPRzioVpbpjsRWZ675KrUL10');
  });
  it('returns null without one', () => {
    expect(placeIdFromHref('https://www.google.com/maps/place/x/data=!1s0x1:0x2')).toBeNull();
  });
});
