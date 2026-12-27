import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSafeProbeUrl, linearForecast, normalizeLogLine } from '../src/lib/pure.ts';

test('isSafeProbeUrl accepts http and https only', () => {
  assert.equal(isSafeProbeUrl('https://example.com/health').ok, true);
  assert.equal(isSafeProbeUrl('http://localhost:3000/api/health').ok, true);
  assert.equal(isSafeProbeUrl('ftp://example.com').ok, false);
  assert.equal(isSafeProbeUrl('javascript:alert(1)').ok, false);
  assert.equal(isSafeProbeUrl('not a url').ok, false);
});

test('linearForecast returns no ETA with fewer than 5 points', () => {
  const r = linearForecast([{ t: 0, v: 10 }, { t: 60000, v: 20 }]);
  assert.equal(r.minutesToFull, null);
  assert.equal(r.current, 20);
});

test('linearForecast projects minutes until the limit for a rising series', () => {
  // +10 per minute, currently 80 → 20 more to reach 100 → 2 minutes.
  const pts = Array.from({ length: 7 }, (_, i) => ({ t: i * 60000, v: 20 + i * 10 }));
  const r = linearForecast(pts, 100);
  assert.equal(r.slopePerMin, 10);
  assert.equal(r.minutesToFull, 2);
});

test('linearForecast has no ETA for a flat or falling series', () => {
  const flat = Array.from({ length: 6 }, (_, i) => ({ t: i * 60000, v: 50 }));
  assert.equal(linearForecast(flat).minutesToFull, null);
  const falling = Array.from({ length: 6 }, (_, i) => ({ t: i * 60000, v: 90 - i * 5 }));
  assert.equal(linearForecast(falling).minutesToFull, null);
});

test('normalizeLogLine collapses variable tokens into templates', () => {
  assert.equal(
    normalizeLogLine('timeout after 800ms calling /api/orders/1234 from 3f9a2b7c8d1e'),
    'timeout after <n> calling <path> from <hex>',
  );
  assert.equal(normalizeLogLine('  pod   restarted  '), 'pod restarted');
});
