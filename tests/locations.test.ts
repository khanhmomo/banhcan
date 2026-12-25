import assert from 'node:assert/strict';
import { test } from 'node:test';

import { normalizeLocationName, looksLikeStreetAddress } from '../src/lib/location-text.ts';
import { parseGoogleMapsLink } from '../src/lib/maps-link.ts';

test('vietnamese normalization is accent-insensitive', () => {
  assert.equal(normalizeLocationName('Chợ Tân Bình'), normalizeLocationName('Cho Tan Binh'));
  assert.equal(normalizeLocationName('Chợ TB'), normalizeLocationName('chợ tb'));
  assert.equal(normalizeLocationName('Nhà của Kha'), 'nha cua kha');
  assert.equal(normalizeLocationName('Đường Nguyễn'), 'duong nguyen');
});

test('normalization collapses punctuation and case', () => {
  assert.equal(
    normalizeLocationName('  8200 Broadway St,  Houston 77061 '),
    '8200 broadway st houston 77061',
  );
  assert.equal(normalizeLocationName('Tân-Bình!!!'), 'tan binh');
});

test('street address detection', () => {
  assert.ok(looksLikeStreetAddress('8200 Broadway St, Houston 77061'));
  assert.ok(looksLikeStreetAddress('11111 Bellaire Boulevard, Houston'));
  assert.ok(looksLikeStreetAddress('1221 Shell Rd'));
  assert.ok(!looksLikeStreetAddress('Chợ Tân Bình'));
  assert.ok(!looksLikeStreetAddress('Nhà của Kha'));
  assert.ok(!looksLikeStreetAddress('Houston'));
  assert.ok(!looksLikeStreetAddress(''));
});

test('full google maps place link parses coordinates and place id', () => {
  const parsed = parseGoogleMapsLink(
    'https://www.google.com/maps/place/8200+Broadway+St,+Houston,+TX+77061/@29.6547,-95.2855,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d29.6547!4d-95.2855',
  );
  assert.ok(parsed.valid);
  assert.equal(parsed.kind, 'full');
  assert.equal(parsed.lat, 29.6547);
  assert.equal(parsed.lng, -95.2855);
  assert.equal(parsed.placeName, '8200 Broadway St, Houston, TX 77061');
});

test('maps link with !1s place id extracts it', () => {
  const parsed = parseGoogleMapsLink(
    'https://www.google.com/maps/place/Foo/@29.7,-95.3/data=!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
  );
  assert.equal(parsed.placeId, 'ChIJd8BlQ2bQI4cRLm2VnKjVk3M');
});

test('maps search link extracts query', () => {
  const parsed = parseGoogleMapsLink('https://www.google.com/maps?q=8200+Broadway+St+Houston');
  assert.ok(parsed.valid);
  assert.equal(parsed.query, '8200 Broadway St Houston');
});

test('shortened links are recognized but carry no location data', () => {
  const short = parseGoogleMapsLink('https://maps.app.goo.gl/abc123');
  assert.ok(short.valid);
  assert.equal(short.kind, 'shortened');
  assert.equal(short.lat, undefined);
  const legacy = parseGoogleMapsLink('https://goo.gl/maps/xyz789');
  assert.equal(legacy.kind, 'shortened');
});

test('non-google and non-maps links are rejected', () => {
  assert.equal(parseGoogleMapsLink('https://evil.example.com/maps').valid, false);
  assert.equal(parseGoogleMapsLink('https://www.google.com/search?q=maps').valid, false);
  assert.equal(parseGoogleMapsLink('ftp://google.com/maps').valid, false);
  assert.equal(parseGoogleMapsLink('not a url').valid, false);
});

test('google country domains are accepted for maps urls', () => {
  const parsed = parseGoogleMapsLink(
    'https://www.google.com.vn/maps/place/Ch%E1%BB%A3+T%C3%A2n+B%C3%ACnh',
  );
  assert.ok(parsed.valid);
  assert.equal(parsed.kind, 'full');
});
