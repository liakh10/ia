/* What the wallet is given, what comes back and where it went:  node site/test/sending.mjs
   The page's own client code as the browser runs it, a made-up chain behind fetch, a made-up wallet. No chain, no key.
   --root <folder> runs the same checks on another copy of the site */
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const at = process.argv.indexOf('--root'), dir = at > 0 ? path.resolve(process.argv[at + 1]) : path.resolve(import.meta.dirname, '../..');
const later = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => later(f, ms / 400, ...a);
const store = new Map(), bus = new EventTarget(), told = [];
const put = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
put('window', globalThis); put('localStorage', { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) });
put('addEventListener', bus.addEventListener.bind(bus)); put('removeEventListener', bus.removeEventListener.bind(bus)); put('dispatchEvent', bus.dispatchEvent.bind(bus));
put('navigator', { userAgent: 'test' });
const W3 = await import('../../ui/web3.js');
const { Keypair, SystemProgram, Transaction, VersionedTransaction, TransactionInstruction, PublicKey } = W3;
const kp = Keypair.generate(), shop = Keypair.generate().publicKey, thief = Keypair.generate().publicKey;
const wire = b => VersionedTransaction.deserialize(Uint8Array.from(Buffer.from(b, 'base64')));
/* ---- the chain */
const c = {};
const calm = () => Object.assign(c, { height: 100, landed: new Map(), sims: [], sends: [], asked: 0, statusDown: false, simDown: false, simErr: null, sendErr: null, loses: false, fails: null, storedAtSend: null });
calm();
const hash = () => PublicKey.unique().toBase58();
const answer = (m, p) => {
  if (m === 'getLatestBlockhash') return { value: { blockhash: hash(), lastValidBlockHeight: c.height + 150 } };
  if (m === 'getBalance') return { value: 1_000_000_000 };
  if (m === 'getBlockHeight') return c.height += 40;
  if (m === 'getRecentPrioritizationFees') return [];
  if (m === 'simulateTransaction') { if (c.simDown) throw Error('busy'); c.sims.push(p[0]); return { value: { err: c.simErr, logs: [], unitsConsumed: 5000, accounts: [{ lamports: 1_000_000_000 - 2_000_000 }] } }; }
  if (m === 'sendTransaction') {
    c.sends.push(p[0]); c.storedAtSend ??= [...store.values()].join(' ');
    const sig = W3.PublicKey ? base58(wire(p[0]).signatures[0]) : '';
    if (!c.loses) c.landed.set(sig, c.fails);
    if (c.sendErr) throw c.sendErr;
    return sig;
  }
  if (m === 'getSignatureStatuses') { c.asked++; if (c.statusDown) throw Error('busy'); return { value: p[0].map(s => c.landed.has(s) ? { slot: 9, err: c.landed.get(s), confirmationStatus: 'confirmed' } : null) }; }
  throw Error('not served: ' + m);
};
globalThis.fetch = async (u, o) => { const b = JSON.parse(o.body); try { return new Response(JSON.stringify({ id: b.id, result: answer(b.method, b.params) })); } catch (e) { return new Response(JSON.stringify({ id: b.id, error: { code: e.code || -32000, message: e.message, data: e.data } })); } };
/* ---- the wallet */
const w = { opened: 0, change: null, says: null };
const sign = t => { w.opened++; if (w.says) throw w.says; if (w.change) t = w.change(t); if (t instanceof Transaction) t.partialSign(kp); else t.sign([kp]); return t; };
window.solana = window.phantom = undefined;
const provider = { isPhantom: true, publicKey: kp.publicKey, on() {}, connect: async () => ({ publicKey: kp.publicKey }), signTransaction: async t => sign(t), signAllTransactions: async ts => ts.map(sign),
  signAndSendTransaction: async t => { const s = sign(t); return { signature: answer('sendTransaction', [Buffer.from(s.serialize()).toString('base64')]) }; } };
window.solana = provider; window.phantom = { solana: provider };
addEventListener('wallet:notice', e => told.push(e.detail));
put('location', { hostname: 'site.test', search: '', href: 'https://site.test/', origin: 'https://site.test' });
put('document', { addEventListener() {}, querySelector: () => null });
window.IA = { LIVE: true };
const wallet = await import(pathToFileURL(path.join(dir, 'ui/wallet.js'))), { base58 } = await import('../../ui/sending.js');
await wallet.connect();
const pay = (lamports = 2_000_000) => [SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: shop, lamports })];
const ways = [['send', async () => { await wallet.send(pay()); return { wait: async () => {} }; }]];
const done = async run => { try { const r = await run(); await r.wait(); return { ok: true, r }; } catch (e) { return e; } };
let bad = 0;
const test = async (name, fn) => { for (const [way, run] of ways) { calm(); store.forEach((v, k) => { if (/sent/.test(k)) store.delete(k); }); told.length = 0; Object.assign(w, { opened: 0, change: null, says: null }); try { await fn(run); console.log(`ok   ${way}: ${name}`); } catch (e) { bad++; console.log(`FAIL ${way}: ${name}: ${String(e.message).split('\n')[0]}`); } } };

await test('lands; the wallet was given the exact message that was tried, and was never asked to send', async run => {
  let given; w.change = t => { given = Buffer.from(t.serialize ? (t instanceof Transaction ? t.serializeMessage() : t.message.serialize()) : []); return t; };
  assert.equal((await done(run)).ok, true); assert.equal(w.opened, 1);
  assert.ok(c.sims.some(s => Buffer.from(wire(s).message.serialize()).equals(given)), 'signed bytes were never tried');
});
await test('the page says how much SOL leaves before the wallet opens', async run => { let before; w.change = t => { before = told.join(); return t; }; await done(run); assert.match(before, /0\.002 SOL leaves/); });
await test('no answer to the trial run: the wallet stays closed', async run => { c.simDown = true; const e = await done(run); assert.equal(w.opened, 0); assert.equal(e.state, 'unsent'); });
await test('a trial run that fails: the wallet stays closed', async run => { c.simErr = { InstructionError: [0, { Custom: 1 }] }; await done(run); assert.equal(w.opened, 0); });
await test('declined is "declined", nothing sent', async run => { w.says = Object.assign(Error('User rejected the request.'), { code: 4001 }); const e = await done(run); assert.equal(e.state, 'declined'); assert.equal(c.sends.length, 0); });
await test('a wallet that returns another receiver is noticed, nothing is sent', async run => {
  w.change = t => { const x = SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: thief, lamports: 9 });
    if (t instanceof Transaction) { t.add(x); return t; }
    return new VersionedTransaction(new W3.TransactionMessage({ payerKey: kp.publicKey, recentBlockhash: t.message.recentBlockhash, instructions: [...W3.TransactionMessage.decompile(t.message).instructions, x] }).compileToV0Message()); };
  const e = await done(run); assert.equal(c.sends.length, 0, 'it was sent'); assert.equal(e.state, 'unsent');
});
await test('a wallet that adds its own guard is fine', async run => {
  const g = new TransactionInstruction({ programId: new PublicKey('L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95'), keys: [], data: Buffer.from([1]) });
  w.change = t => { if (t instanceof Transaction) { t.add(g); return t; } return new VersionedTransaction(new W3.TransactionMessage({ payerKey: kp.publicKey, recentBlockhash: t.message.recentBlockhash, instructions: [...W3.TransactionMessage.decompile(t.message).instructions, g] }).compileToV0Message()); };
  assert.equal((await done(run)).ok, true);
});
await test('the signature is written down before the bytes leave', async run => { await done(run); assert.match(c.storedAtSend, new RegExp(base58(wire(c.sends[0]).signatures[0]))); });
await test('statuses that cannot be read are never "expired": one signature only', async run => { c.statusDown = true; const e = await done(run); assert.equal(w.opened, 1, `the wallet was opened ${w.opened} times for one payment`); assert.equal(e.state, 'unseen'); });
await test('an error from the node after signing is not "not sent"', async run => { c.sendErr = Error('gateway timeout'); assert.equal((await done(run)).ok, true); assert.equal(w.opened, 1); });
await test('landed and failed is "failed", and is not signed again', async run => { c.fails = { InstructionError: [0, { Custom: 6001 }] }; const e = await done(run); assert.equal(e.state, 'failed'); assert.equal(w.opened, 1); });
await test('proven gone (height past, status read as missing) is "expired", nothing is signed again by itself', async run => { c.loses = true; const e = await done(run); assert.equal(e.state, 'expired'); assert.equal(w.opened, 1); });
await test('pressing again while the first is unseen looks first and signs nothing', async run => {
  c.statusDown = true; await done(run); assert.equal(w.opened, 1);
  await done(run); assert.equal(w.opened, 1, 'a second payment was signed blind');
  c.statusDown = false; const e = await done(run); assert.equal(w.opened, 1); assert.match(e.message, /has landed after all/);
  assert.equal((await done(run)).ok, true); assert.equal(w.opened, 2);
});
await test('a trial run that takes more than the page allows: the wallet stays closed', async () => { const e = await done(async () => { await wallet.send(pay(), e => e.message, { least: -1_000_000 }); return { wait: async () => {} }; }); assert.equal(w.opened, 0); assert.match(e.message, /more than the .* this page allows/); });
window.IA.LIVE = false;
await test('before the launch has finished the wallet stays closed', async run => { const e = await done(run); assert.equal(w.opened, 0); assert.match(e.message, /launch/); });
{ const { refuse } = await import('../../api/rpc.js');
  const call = ixs => { const t = new Transaction({ feePayer: kp.publicKey, recentBlockhash: hash() }); ixs.forEach(i => t.add(i)); return { jsonrpc: '2.0', method: 'sendTransaction', params: [Buffer.from(t.serialize({ requireAllSignatures: false })).toString('base64'), { encoding: 'base64' }] }; };
  const ours = new TransactionInstruction({ programId: new PublicKey('CAnntf6D3Ec3jZpzqSDmShvWbmvF6Dhk9rJYR1jxyVnr'), keys: [], data: Buffer.from([1]) });
  assert.equal(refuse(call([ours])), null); assert.match(refuse(call(pay())), /only transactions/); assert.match(refuse(call([ours, ...pay()])), /only transactions/); console.log('ok   the proxy sends transactions of this program and no others'); }
console.log(bad ? `${bad} failed` : 'all good'); process.exit(bad ? 1 : 0);
