import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSafeProbeUrl } from '../src/lib/pure.ts';

test('probe URL guard rejects credentials-free non-http schemes', () => {
  assert.equal(isSafeProbeUrl('file:///etc/passwd').ok, false);
  assert.equal(isSafeProbeUrl('https://example.com').ok, true);
});
