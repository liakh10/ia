#!/usr/bin/env node
// The Apostille side of runner/test/sealed.sh on the runner's local validator (the apostille program's quick build is loaded next to ia):
//   node sealed-setup.mjs chain   <run dir> <apostille repo> <rpc> <authority.json>
//     init_config with the validator's genesis hash as the cluster domain, a short notary delay, one Grade B lab notary (key made here,
//     proposed, activated), a fee payer, and one tab with a session-key token (TAB-2: program id + domain). Writes notary.json (the
//     gateway's key), payer.json (pays the reserve fee only), tab.token, env.sh (public values). Prints public keys only.
//   node sealed-setup.mjs reserve <run dir> <apostille repo> <rpc> <gateway url>
//     the first paid call on a fresh tab: a probe is refused with 402 tab_reserve (nothing goes upstream), then ensureReserve from
//     @apostille/sdk fetches the notary's signed reservation, checks it against program id + domain + tab, and submits `reserve`.
// Every key here is a throwaway for one local run.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const [mode, run, ap, rpc, last] = process.argv.slice(2);
const sdk = await import(path.join(ap, 'sdk/dist/index.js'));
const seedOf = k => k.export({ format: 'der', type: 'pkcs8' }).subarray(16);
const pubOf = k => crypto.createPublicKey(k).export({ format: 'der', type: 'spki' }).subarray(12);

if (mode === 'chain') {
  const { web3, makeAp, makeSender, loadKey, sleep, bs58 } = await import(path.join(ap, 'program/ops.mjs'));
  const { BN } = createRequire(path.join(ap, 'program/package.json'))('@coral-xyz/anchor');
  const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL: SOL } = web3;
  const conn = new Connection(rpc, 'confirmed');
  const airdrop = async (k, s) => conn.confirmTransaction(await conn.requestAirdrop(new PublicKey(k), s * SOL), 'confirmed');
  const sender = kp => makeSender(conn, kp.publicKey, { local: true, signer: kp, quiet: true });
  const admin = loadKey(last);
  await airdrop(admin.publicKey, 20);
  const A = makeAp(conn, admin.publicKey);
  const { K, PID, m } = A;
  const send = sender(admin);
  const genesis = await conn.getGenesisHash();
  await send([await m.initConfig([...bs58.decode(genesis)]).accountsPartial({ admin: admin.publicKey, config: K.config, witnessPool: K.pool(1), fidelity: K.pool(2), treasury: K.pool(3), programData: K.programData }).instruction()], 'init', { units: 600_000 });
  let cfg = await A.fetch('config', K.config);
  await send([await m.setParams({ ...cfg.params, notaryDelay: new BN(3) }).accountsPartial({ admin: admin.publicKey, config: K.config }).instruction()], 'params');
  cfg = await A.fetch('config', K.config);
  const fee = BigInt(cfg.params.feePerCall.toString());

  const nk = crypto.generateKeyPairSync('ed25519').privateKey;
  fs.writeFileSync(path.join(run, 'notary.json'), JSON.stringify([...seedOf(nk), ...pubOf(nk)]), { mode: 0o600 });
  const notary = new PublicKey(pubOf(nk));
  const log = Keypair.generate();
  await send([await A.createBatchLogIx(admin.publicKey, log.publicKey, 'quick'),
    await m.proposeNotary(notary, 0, [...Buffer.alloc(32)], [...crypto.createHash('sha256').update('ia sealed e2e').digest()], admin.publicKey)
      .accountsPartial({ admin: admin.publicKey, config: K.config, notary: K.notary(notary), batchLog: log.publicKey, measurement: null }).instruction()], 'propose', { extra: [log], units: 600_000 });
  const s0 = await conn.getSlot('confirmed');
  while ((await conn.getSlot('confirmed')) < s0 + 5) await sleep(200);
  await send([await m.activateNotary().accountsPartial({ config: K.config, notary: K.notary(notary), measurement: null }).instruction()], 'activate');
  const n = await A.fetch('notary', K.notary(notary));
  if (n.status !== 1) throw Error('the notary is not active');

  const owner = Keypair.generate(), payer = Keypair.generate();
  await airdrop(owner.publicKey, 2); await airdrop(payer.publicKey, 1);
  fs.writeFileSync(path.join(run, 'payer.json'), JSON.stringify([...payer.secretKey]), { mode: 0o600 });
  const session = crypto.generateKeyPairSync('ed25519').privateKey;
  const deposit = 400n * fee; // 400 calls; the notary reserves 200 of them per step
  const tab = K.tab(owner.publicKey, 0);
  await sender(owner)([await m.openTab(new BN(0), new BN(deposit.toString()), [...crypto.createHash('sha256').update(pubOf(session)).digest()], new BN(deposit.toString()), 0)
    .accountsPartial({ owner: owner.publicKey, config: K.config, tab }).instruction()], 'open tab');
  const token = await sdk.makeTabToken({ programId: PID.toBase58(), domain: genesis, tab: tab.toBase58(), expiresSlot: (await conn.getSlot('confirmed')) + 1_000_000, sessionSecretKey: new Uint8Array(seedOf(session)) });
  fs.writeFileSync(path.join(run, 'tab.token'), token, { mode: 0o600 });
  fs.writeFileSync(path.join(run, 'env.sh'), `ap_program=${PID.toBase58()}\nap_domain=${genesis}\nap_notary=${notary.toBase58()}\nap_tab=${tab.toBase58()}\nap_fee=${fee}\n`);
  console.log(`apostille on ${rpc}: program ${PID.toBase58()}, domain ${genesis}, notary ${notary.toBase58()} active (index ${n.index}), tab ${tab.toBase58()} deposit ${deposit} lamports (fee ${fee})`);
} else if (mode === 'reserve') {
  const env = Object.fromEntries(fs.readFileSync(path.join(run, 'env.sh'), 'utf8').trim().split('\n').map(l => l.split('=')));
  const token = fs.readFileSync(path.join(run, 'tab.token'), 'utf8').trim();
  const probe = await fetch(last + '/anthropic/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': 'sk-not-a-key', 'apostille-tab': token },
    body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 8, messages: [{ role: 'user', content: 'hi' }] }) });
  await probe.arrayBuffer();
  if (!sdk.isTabReserve(probe)) throw Error(`expected 402 tab_reserve before the reservation, got ${probe.status} ${probe.headers.get('apostille-error')}`);
  const r = await sdk.ensureReserve({ gateway: last, tabToken: token, programId: env.ap_program, domain: env.ap_domain,
    send: sdk.payerSender({ rpc: sdk.httpRpc(rpc), payerSecretKey: Uint8Array.from(JSON.parse(fs.readFileSync(path.join(run, 'payer.json'), 'utf8'))) }) });
  if (!r.sent) throw Error('no reservation was sent: ' + JSON.stringify(r.offer));
  await new Promise(x => setTimeout(x, 700)); // past the gateway's tab cache floor
  const again = await sdk.fetchReserveOffer({ gateway: last, tabToken: token });
  if (again.needed) throw Error('the notary still asks for a reservation: ' + JSON.stringify(again));
  console.log(`reserve: 402 tab_reserve before; notary ${r.offer.notary} reserved ${r.offer.reserved} lamports of tab ${r.offer.tab} (tx ${r.signature}); held now ${again.held}`);
} else {
  console.error('usage: sealed-setup.mjs chain|reserve <run dir> <apostille repo> <rpc> <authority.json|gateway url>');
  process.exit(2);
}
