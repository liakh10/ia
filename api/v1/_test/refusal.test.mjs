// A node that stops serving the account lists (Agave 5.0): the SDK's list and the site's RPC proxy, against fake nodes on this machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Rpc } from '../../../sdk/dist/index.js';
import { poolFetch } from '../../_upstream.js';
import { refuse } from '../../rpc.js';

const P = 'CAnntf6D3Ec3jZpzqSDmShvWbmvF6Dhk9rJYR1jxyVnr';
const rows = Array.from({ length: 5 }, (_, i) => ({ pubkey: 'k' + i, account: { owner: P, lamports: 1, data: ['AAAA', 'base64'] } }));
const GONE = [200, { error: { code: -32601, message: 'Method not found' } }], TOKEN = [403, { error: { code: -32602, message: 'Indexed requests require a personal token' } }], BUSY = [429, { error: { code: 429, message: 'busy' } }];
let mode = 'v2';
const node = http.createServer((q, r) => { let b = ''; q.on('data', d => { b += d; }).on('end', () => {
  const { id, method, params } = JSON.parse(b), second = q.url.startsWith('/second'), list = /ProgramAccounts/.test(method), v2 = method.endsWith('V2');
  let out = [200, { result: 9 }];
  if (list) {
    if (mode === 'gone' || (mode === 'first-gone' && !second) || (mode === 'v1' && v2)) out = GONE; else if (mode === 'token' && !second) out = TOKEN; else if (mode === 'busy') out = BUSY;
    else if (v2) { const k = params[1].paginationKey; out = !k ? [200, { result: { context: { slot: 9 }, value: { accounts: rows.slice(0, 2), paginationKey: 'two' } } }] : mode === 'cut' ? BUSY : [200, { result: { context: { slot: 10 }, value: { accounts: rows.slice(2), paginationKey: null } } }]; }
    else out = [200, { result: { context: { slot: 9 }, value: rows } }];
  }
  r.writeHead(out[0], { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, ...out[1] }));
}); });
await new Promise(r => node.listen(0, '127.0.0.1', r));
test.after(() => node.close());
const at = `http://127.0.0.1:${node.address().port}`;
const pool = () => new Rpc(at, { fetch: poolFetch([`${at}/first`, `${at}/second`]) });

for (const m of ['v2', 'v1', 'first-gone', 'token']) test(`the whole list, ${m}`, async () => { mode = m; const r = await pool().getProgramAccountsWithSlot(P, []); assert.equal(r.accounts.length, 5); assert.equal(r.slot, 9); });
for (const m of ['gone', 'busy', 'cut']) test(`an error, never a short list, ${m}`, async () => { mode = m; await assert.rejects(pool().getProgramAccounts(P, [])); });
test('the proxy serves the paged list for our program only, filtered and capped', () => {
  const call = (id, o) => refuse({ jsonrpc: '2.0', method: 'getProgramAccountsV2', params: [id, o] }), filters = [{ dataSize: 1 }];
  assert.equal(call(P, { filters, limit: 1000 }), null);
  assert.ok(call(P, { filters, limit: 5000 })); assert.ok(call(P, { filters })); assert.ok(call(P, { limit: 10 })); assert.ok(call('11111111111111111111111111111111', { filters, limit: 10 }));
});
