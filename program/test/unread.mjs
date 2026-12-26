// The close against a node that does not answer its lists or accounts: it must stop, and never reach the closing of the program.
// Fake node on this machine, a throwaway key.  node program/test/unread.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { web3 } from '../ops.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-unread-')), key = path.join(dir, 'dev.json');
fs.writeFileSync(key, JSON.stringify([...web3.Keypair.generate().secretKey]), { mode: 0o600 });
let mode, asked = [];
const node = http.createServer((q, r) => { let b = ''; q.on('data', d => { b += d; }).on('end', () => {
  const { id, method } = JSON.parse(b); asked.push(method);
  const ctx = { slot: 9 }, GONE = { error: { code: -32601, message: 'Method not found' } }, one = { pubkey: web3.Keypair.generate().publicKey.toBase58(), account: { owner: 'CAnntf6D3Ec3jZpzqSDmShvWbmvF6Dhk9rJYR1jxyVnr', lamports: 5e9, executable: false, rentEpoch: 0, space: 3, data: ['AAAA', 'base64'] } };
  let out = GONE;
  if (method === 'getBalance') out = { result: { context: ctx, value: 1 } };
  else if (method === 'getAccountInfo') out = mode === 'account' ? { error: { code: -32603, message: 'internal' } } : { result: { context: ctx, value: null } };
  else if (/ProgramAccounts/.test(method)) out = mode === 'left' ? { result: { context: ctx, value: { accounts: [one], paginationKey: null } } } : GONE;
  r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, ...out }));
}); });
await new Promise(r => node.listen(0, '127.0.0.1', r));
const run = m => new Promise(done => { mode = m; asked = []; let out = ''; const p = spawn('node', [path.join(here, '../wind-down.mjs'), '--keypair', key, '--url', `http://127.0.0.1:${node.address().port}`]); p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('exit', code => done({ code, out })); });
for (const [m, want] of [['account', /stopped/i], ['list', /stopped/i], ['left', /STOPPED: the program still owns 1 account/]]) {
  const r = await run(m);
  assert.notEqual(r.code, 0, m + r.out); assert.match(r.out, want, m); assert.doesNotMatch(r.out, /sol-ops close|already closed\b.*\n.*program: already/);
  console.log(`ok  ${m}: exit ${r.code}, the program was not touched`);
}
node.close(); fs.rmSync(dir, { recursive: true, force: true }); console.log('all good'); process.exit(0);
