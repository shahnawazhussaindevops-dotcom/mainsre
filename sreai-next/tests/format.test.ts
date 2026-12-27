import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ago, duration, pct, num, healthPill, severityPill, levelClass } from '../src/lib/client/format.ts';

test('ago formats relative times', () => {
  const now = 1_000_000_000;
  assert.equal(ago(now - 5_000, now), '5s ago');
  assert.equal(ago(now - 120_000, now), '2m ago');
  assert.equal(ago(null, now), 'never');
});

test('duration formats seconds into compact units', () => {
  assert.equal(duration(45), '45s');
  assert.equal(duration(3 * 3600 + 5 * 60), '3h 5m');
});

test('pct and num handle null and decimals', () => {
  assert.equal(pct(null), '—');
  assert.equal(pct(42.6), '43%');
  assert.equal(num(1234.5, 1), '1234.5');
});

test('pill and level classes are defined for every known value', () => {
  assert.match(healthPill('down'), /red/);
  assert.match(severityPill('critical'), /red/);
  assert.match(levelClass('ERROR'), /red/);
});
