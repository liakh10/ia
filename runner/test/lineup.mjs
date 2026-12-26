// Every model string of program/lineup.json must have an adapter and fit the 64 bytes the program stores: a string on chain is only
// changed after a day. No model is called.  node runner/test/lineup.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { parseModel } from '../../adapters/index.mjs';
import { BASES } from '../../adapters/openai.mjs';
const { models } = JSON.parse(fs.readFileSync(new URL('../../program/lineup.json', import.meta.url), 'utf8'));
assert.equal(new Set(models).size, models.length, 'a model is listed twice');
for (const m of models) {
  const { provider, id } = parseModel(m);
  assert.ok(provider === 'anthropic' || provider === 'google' || BASES[provider], `no adapter for ${m}`);
  if (provider === 'openrouter' || provider === 'gateway') assert.match(id, /^[^/]+\/[^/]+$/, `${m}: this router wants <maker>/<model>`);
  assert.ok(Buffer.byteLength(m) <= 64, `${m} is over 64 bytes`);
  console.log('ok  ' + m);
}
