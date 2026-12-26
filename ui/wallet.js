/* A Solana wallet in the page. Every wallet the browser offers (wallet-standard wallets, Phantom, Solflare, Backpack) is listed
   in a picker, never just the first one; on localhost the lab's dev wallet is offered too. One connection at a time. */
import { PublicKey, Transaction, VersionedTransaction, TransactionMessage, ComputeBudgetProgram } from './chain.js';
import { makeSender, base58 } from './sending.js';
import { rpc, LOCAL } from './data.js';
import { esc } from './fmt.js';

const std = new Map();
const register = w => { if (w && w.name && w.features && (w.features['solana:signTransaction'] || w.features['solana:signAndSendTransaction'])) std.set(w.name, w); };
try {
  addEventListener('wallet-standard:register-wallet', e => { try { e.detail(register); } catch {} });
  dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: { register } }));
} catch {}

const W = { name: null, address: null, sign: null, signMessage: null };
const none = () => Object.assign(Error('This wallet cannot sign without sending by itself. Use another one.'), { state: 'unsent', human: true });
const bytesOf = tx => Uint8Array.from(tx.serialize({ requireAllSignatures: false, verifySignatures: false }));
const emit = () => dispatchEvent(new CustomEvent('ia:wallet', { detail: { address: W.address, name: W.name } }));
export const address = () => W.address;
const KEY = 'ia:wallet';

async function labWallet() {
  if (!LOCAL) return null;
  try { const r = await fetch('/lab/wallet'); if (!r.ok) return null; return (await r.json()).address; } catch { return null; }
}

/** what the browser offers, as [{ id, name, connect() → { address, sign(tx) → signed bytes, signMessage(bytes) → sig } }] */
export async function available() {
  const list = [];
  const lab = await labWallet();
  if (lab) list.push({ id: 'lab', name: 'Lab dev wallet', connect: async () => ({
    address: lab,
    sign: async tx => { const msg = tx.serializeMessage(); const r = await fetch('/lab/wallet/sign', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: btoa(String.fromCharCode(...msg)) }) }).then(r => r.json()); tx.addSignature(new PublicKey(lab), Uint8Array.from(atob(r.signature), c => c.charCodeAt(0))); return bytesOf(tx); },
    signMessage: async bytes => { const r = await fetch('/lab/wallet/sign', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: btoa(String.fromCharCode(...bytes)) }) }).then(r => r.json()); return Uint8Array.from(atob(r.signature), c => c.charCodeAt(0)); },
  }) });
  const seen = new Set();
  for (const [name, w] of std) {
    seen.add(name);
    list.push({ id: 'std:' + name, name, connect: async () => {
      const r = await w.features['standard:connect'].connect();
      const acc = r.accounts[0];
      return {
        address: acc.address,
        sign: async tx => { const f = w.features['solana:signTransaction']; if (!f) throw none(); return (await f.signTransaction({ account: acc, chain: chain(), transaction: bytesOf(tx) }))[0].signedTransaction; },
        signMessage: async bytes => (await w.features['solana:signMessage'].signMessage({ account: acc, message: bytes }))[0].signature,
      };
    } });
  }
  const injected = [['Phantom', window.phantom && window.phantom.solana], ['Solflare', window.solflare], ['Backpack', window.backpack && window.backpack.solana]];
  for (const [name, p] of injected) if (p && !seen.has(name)) list.push({ id: 'inj:' + name, name, connect: async () => {
    const r = await p.connect();
    return {
      address: (r && r.publicKey ? r.publicKey : p.publicKey).toString(), sign: async tx => { if (!p.signTransaction) throw none(); return bytesOf(await p.signTransaction(tx)); },
      signMessage: async bytes => { const s = await p.signMessage(bytes, 'utf8'); return s.signature || s; },
    };
  } });
  return list;
}
const chain = () => (window.IA && window.IA.NETWORK === 'devnet') ? 'solana:devnet' : LOCAL ? 'solana:localnet' : 'solana:mainnet';

function picker(list) {
  return new Promise((ok, no) => {
    const box = document.createElement('div');
    box.className = 'wallet-pick';
    box.innerHTML = `<div role="dialog" aria-modal="true" aria-label="Choose a wallet"><strong>Choose a wallet</strong>${list.map(w => `<button class="btn ghost" data-id="${esc(w.id)}">${esc(w.name)}</button>`).join('')}<button class="btn small ghost" data-id="">Cancel</button></div>`;
    box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b && e.target !== box) return; box.remove(); const w = b && list.find(x => x.id === b.dataset.id); w ? ok(w) : no(Error('no wallet chosen')); });
    document.body.append(box);
    box.querySelector('button').focus();
  });
}

/** on a phone without an injected wallet: open this page inside a wallet app's browser (Phantom, Solflare deep links) */
function deepLinks() {
  const here = encodeURIComponent(location.href), ref = encodeURIComponent(location.origin);
  const links = [['Phantom', `https://phantom.app/ul/browse/${here}?ref=${ref}`], ['Solflare', `https://solflare.com/ul/v1/browse/${here}?ref=${ref}`]];
  const box = document.createElement('div');
  box.className = 'wallet-pick';
  box.innerHTML = `<div role="dialog" aria-modal="true" aria-label="Open in a wallet app"><strong>Open this page in your wallet app</strong>${links.map(([n, u]) => `<a class="btn ghost" href="${esc(u)}">${esc(n)}</a>`).join('')}<button class="btn small ghost">Cancel</button></div>`;
  box.addEventListener('click', e => { if (e.target.closest('button') || e.target === box) box.remove(); });
  document.body.append(box);
}
const MOBILE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');

export async function connect() {
  const list = await available();
  if (!list.length && MOBILE) { deepLinks(); throw Error('Open this page in your wallet app to connect.'); }
  if (!list.length) throw Error('No Solana wallet found. Install Phantom, Solflare or Backpack, or open this page in your wallet app.');
  const w = list.length === 1 ? list[0] : await picker(list);
  const c = await w.connect();
  Object.assign(W, { name: w.name, sign: null, signMessage: null, ...c });
  try { localStorage.setItem(KEY, w.id); } catch {}
  emit();
  return W.address;
}
export async function ensure() { return W.address || connect(); }

const notice = text => { try { dispatchEvent(new CustomEvent('wallet:notice', { detail: text })); } catch {} };
/* the wallet signs and hands the bytes back; it is never asked to send, so what leaves is what this page tried */
async function signAll(txs) { const back = []; for (const t of txs) back.push(await W.sign(Transaction.from(t.serialize()))); return back; }
const sender = makeSender({ web3: { VersionedTransaction, TransactionMessage }, rpc, me: () => new PublicKey(W.address), signAll, key: KEY + ':sent', notice });
setTimeout(() => sender.resume().catch(() => {}), 1200); // what became of a transaction the last page sent
const budget = (ixs, units, price) => [ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: price }), ...ixs];

/** try, sign in the wallet, compare, send, confirm; returns the signature. `least`: lamports the wallet's balance may change by at
 *  the least, negative when paying (sending.js). LIVE in config.js is the last step of the launch: until then no wallet opens */
export async function send(instructions, explain = e => e.message, { least } = {}) {
  if (!LOCAL && !(window.IA && window.IA.LIVE === true)) throw Error('This opens when the launch has finished. Nothing was signed.');
  await ensure();
  try {
    const r = await sender.run(instructions, { legacy: true, price: 100_000, budget, least });
    await r.wait();
    return r.signature;
  } catch (e) {
    const text = explain(e);
    throw Object.assign(Error(e.state === 'failed' ? `It landed and was refused, only the network fee was spent: ${text}` : text), { state: e.state });
  }
}
export async function signText(text) { await ensure(); return W.signMessage(new TextEncoder().encode(text)); }

export { base58 };

/* what the trial run showed before the wallet opens, and how an earlier transaction ended */
addEventListener('wallet:notice', e => { const n = document.querySelector('[data-done]') || document.querySelector('[data-err]'); if (n) n.textContent = e.detail; });

/* the header button */
emit();
document.addEventListener('click', e => { if (e.target.closest('[data-wallet]')) connect().catch(err => console.warn(err.message)); });
