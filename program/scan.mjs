/* Account scans that survive Agave 5.0, for the browser and for functions. Ways, in order: Helius' paged V2 methods, the old
   method names, and for one coin the wallet's associated accounts read by address (any node serves that).
   Two rules: a read that failed throws, it never looks like an empty wallet; and a list cut short is never returned as whole.
   `rpc(method, params)` resolves to the result or throws an Error with .code; this file never sees a node's url. */
export const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

/* the node will not serve this method at all, as opposed to being busy or judging the parameters */
export const notServed = e => !!e && (e.code === -32601 || e.code === -32010 || e.notServed === true
  || /method not found|personal token|excluded from account secondary indexes/i.test(String(e.message)));
const refused = e => notServed(e) || (!!e && (e.code === 401 || e.code === 403)); // a door closed to us: another way may be open

export class ScanUnavailable extends Error {
  constructor(method, tried, cause) {
    super('This list could not be read from the chain right now. Nothing is wrong with your wallet, please try again in a moment.');
    this.name = 'ScanUnavailable'; this.code = 'SCAN_UNAVAILABLE'; this.method = method; this.tried = tried; this.cause = cause;
  }
}
/* call this before anything that sends SOL, closes an account or pays by a list */
export function requireComplete(r) {
  if (!r || r.complete !== true) throw Object.assign(Error('The list of accounts is not complete, so nothing was sent or closed.'), { code: 'SCAN_INCOMPLETE' });
  return r;
}

const A58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function base58(bytes) {
  let n = 0n, s = '';
  for (const b of bytes) n = n * 256n + BigInt(b);
  while (n > 0n) { s = A58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b) break; s = '1' + s; }
  return s;
}
const bytesOf = d => { const s = Array.isArray(d) ? d[0] : d; return typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(s, 'base64')) : Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const u64 = (d, o) => { let v = 0n; for (let i = 7; i >= 0; i--) v = v * 256n + BigInt(d[o + i]); return v; };
/* mint, owner and raw amount of a token account in either encoding */
export function readToken(account) {
  const p = account.data && account.data.parsed;
  if (p) return { mint: p.info.mint, owner: p.info.owner, raw: BigInt(p.info.tokenAmount.amount) };
  const d = bytesOf(account.data);
  if (d.length < 72) throw Error('a token account shorter than its own layout');
  return { mint: base58(d.subarray(0, 32)), owner: base58(d.subarray(32, 64)), raw: u64(d, 64) };
}

function pageOf(r) {
  const v = r && r.value, box = v && !Array.isArray(v) ? v : r;
  const list = Array.isArray(r) ? r : Array.isArray(v) ? v : box && Array.isArray(box.accounts) ? box.accounts : null;
  if (!list) throw Error('the node answered with something that is not a list');
  return { list, key: Array.isArray(r) ? null : box.paginationKey || r.paginationKey || null, slot: r.context && Number.isFinite(r.context.slot) ? r.context.slot : null };
}

export function makeScan({ rpc, ata = null, indexed = true, pageLimit = 1000, maxPages = 200, now = Date.now, memory = 600_000 } = {}) {
  if (typeof rpc !== 'function') throw Error('makeScan needs rpc(method, params)');
  const missing = new Map(); // V2 method -> until when it is not worth asking

  async function pages(method, params, at) {
    const seen = new Set(), keys = new Set(), accounts = [];
    let key = null, slot = null;
    for (let n = 0; ; n++) {
      if (n >= maxPages) throw Object.assign(Error(`the list is longer than ${maxPages} pages`), { code: 'SCAN_TOO_LONG' });
      const p = params.slice();
      p[at] = { ...p[at], withContext: true, limit: pageLimit, ...(key ? { paginationKey: key } : {}) };
      const g = pageOf(await rpc(method, p));
      for (const a of g.list) if (!seen.has(a.pubkey)) { seen.add(a.pubkey); accounts.push(a); }
      if (g.slot !== null) slot = slot === null ? g.slot : Math.min(slot, g.slot); // the oldest page speaks for the list
      if (!g.key) return { accounts, slot };
      if (keys.has(g.key)) throw Object.assign(Error('the node repeats the same page'), { code: 'SCAN_LOOP' });
      keys.add(g.key); key = g.key;
    }
  }
  /* V2, then the old name. Throws ScanUnavailable only when both are refused; any other failure goes up as it is */
  async function scan(v2, v1, params, at) {
    const tried = [];
    let last = null;
    if (indexed && !(missing.get(v2) > now())) {
      tried.push('v2');
      try { return { ...(await pages(v2, params, at)), via: 'v2', complete: true }; }
      catch (e) { if (!refused(e)) throw e; last = e; if (notServed(e)) missing.set(v2, now() + memory); }
    }
    tried.push('v1');
    try {
      const p = params.slice(); p[at] = { ...p[at], withContext: true };
      if (v1 === 'getTokenAccountsByOwner') delete p[at].withContext; // it always answers with the context
      const g = pageOf(await rpc(v1, p));
      return { accounts: g.list, slot: g.slot, via: 'v1', complete: true };
    } catch (e) { if (!refused(e)) throw e; last = e; }
    throw new ScanUnavailable(v1, tried, last);
  }

  const programAccounts = (programId, { filters, dataSlice, encoding = 'base64', commitment = 'confirmed' } = {}) =>
    scan('getProgramAccountsV2', 'getProgramAccounts', [String(programId), { encoding, commitment, ...(filters ? { filters } : {}), ...(dataSlice ? { dataSlice } : {}) }], 1);

  async function associated(owner, mint, encoding, commitment, cause) {
    const programs = [TOKEN, TOKEN_2022], keys = await Promise.all(programs.map(p => ata(owner, mint, p)));
    const r = await rpc('getMultipleAccounts', [keys.map(String), { encoding, commitment }]);
    if (!r || !Array.isArray(r.value) || r.value.length !== keys.length) throw new ScanUnavailable('getTokenAccountsByOwner', ['v2', 'v1', 'ata'], cause);
    const accounts = [];
    r.value.forEach((account, i) => {
      if (!account || account.owner !== programs[i]) return;
      const t = readToken(account);
      if (t.mint === mint && t.owner === owner) accounts.push({ pubkey: String(keys[i]), account }); // an account may have been handed to another owner
    });
    return { accounts, slot: r.context ? r.context.slot : null, via: 'ata', complete: false };
  }
  /* what: { mint }, { programId }, or nothing for both token programs. `whole` refuses the associated-accounts answer */
  async function tokenAccounts(owner, what = {}, { encoding = 'jsonParsed', commitment = 'confirmed', dataSlice, whole = false } = {}) {
    owner = String(owner);
    if (!what.mint && !what.programId) {
      const both = [];
      for (const programId of [TOKEN, TOKEN_2022]) both.push(await tokenAccounts(owner, { programId }, { encoding, commitment, dataSlice, whole }));
      const slots = both.map(b => b.slot).filter(s => s !== null);
      return { accounts: both.flatMap(b => b.accounts), slot: slots.length ? Math.min(...slots) : null, via: both[0].via, complete: both.every(b => b.complete) };
    }
    const filter = what.mint ? { mint: String(what.mint) } : { programId: String(what.programId) };
    try {
      const r = await scan('getTokenAccountsByOwnerV2', 'getTokenAccountsByOwner', [owner, filter, { encoding, commitment, ...(dataSlice ? { dataSlice } : {}) }], 2);
      if (encoding !== 'jsonParsed') return r;
      // V2 also lists accounts whose mint is closed, as raw bytes among the parsed ones; the old name left them out, and so does this
      const accounts = r.accounts.filter(a => a.account.data && a.account.data.parsed);
      return accounts.length === r.accounts.length ? r : { ...r, accounts, unparsed: r.accounts.length - accounts.length };
    }
    catch (e) {
      if (!(e instanceof ScanUnavailable) || !filter.mint || !ata || whole || dataSlice) throw e;
      return associated(owner, filter.mint, encoding, commitment, e);
    }
  }
  async function holding(owner, mint) {
    const r = await tokenAccounts(owner, { mint });
    return { ...r, raw: r.accounts.reduce((s, a) => s + readToken(a.account).raw, 0n) };
  }
  /* true or false only when it is known; coins may sit in an account the short way does not see, and then it throws */
  async function holdsAtLeast(owner, mint, min) {
    const h = await holding(owner, mint);
    if (h.raw >= BigInt(min)) return true;
    if (!h.complete) throw new ScanUnavailable('getTokenAccountsByOwner', ['v2', 'v1', 'ata'], null);
    return false;
  }
  async function mintAccounts(mint, tokenProgram) {
    const out = [], slots = [];
    let via = null;
    for (const p of tokenProgram ? [String(tokenProgram)] : [TOKEN, TOKEN_2022]) {
      const r = await programAccounts(p, { dataSlice: { offset: 32, length: 40 }, filters: [{ memcmp: { offset: 0, bytes: String(mint) } }, ...(p === TOKEN ? [{ dataSize: 165 }] : [])] });
      via = r.via; if (r.slot !== null) slots.push(r.slot);
      for (const a of r.accounts) { const d = bytesOf(a.account.data); if (d.length >= 40) out.push({ address: a.pubkey, owner: base58(d.subarray(0, 32)), raw: u64(d, 32) }); }
    }
    return { accounts: out, slot: slots.length ? Math.min(...slots) : null, via, complete: true };
  }
  async function largest(mint, tokenProgram, n = 20) {
    try {
      const r = await mintAccounts(mint, tokenProgram);
      r.accounts.sort((a, b) => (b.raw > a.raw ? 1 : b.raw < a.raw ? -1 : 0));
      return { ...r, accounts: r.accounts.slice(0, n) };
    } catch (e) {
      if (!(e instanceof ScanUnavailable)) throw e;
      try {
        const r = await rpc('getTokenLargestAccounts', [String(mint), { commitment: 'confirmed' }]);
        if (!r || !Array.isArray(r.value)) throw e;
        return { accounts: r.value.slice(0, n).map(a => ({ address: a.address, owner: null, raw: BigInt(a.amount) })), slot: r.context ? r.context.slot : null, via: 'largest', complete: true };
      } catch (x) { if (x === e || refused(x)) throw new ScanUnavailable('getTokenLargestAccounts', [...e.tried, 'largest'], x); throw x; }
    }
  }

  /* an rpc-shaped function: old names in, old shapes out, everything else passed on. It never answers with the short way */
  function asLegacy() {
    const context = async (read) => {
      let r = await read(), slot = r.slot;
      if (slot === null) { slot = await rpc('getSlot', [{ commitment: 'confirmed' }]); r = await read(); } // the slot must be older than the list
      return { context: { slot }, value: r.accounts };
    };
    return async (method, params = [], ...rest) => {
      if (method === 'getProgramAccounts') {
        const { withContext, ...o } = params[1] || {};
        const read = () => programAccounts(params[0], o);
        return withContext ? context(read) : (await read()).accounts;
      }
      if (method === 'getTokenAccountsByOwner') return context(() => tokenAccounts(params[0], params[1], { encoding: 'base64', ...(params[2] || {}), whole: true }));
      return rpc(method, params, ...rest);
    };
  }
  /* a web3.js Connection that lists through this file; same argument and answer types as before */
  function patchConnection(conn, { PublicKey }) {
    const legacy = asLegacy(), cfg = c => (typeof c === 'string' ? { commitment: c } : { ...(c || {}) });
    const raw = a => ({ pubkey: new PublicKey(a.pubkey), account: { ...a.account, owner: new PublicKey(a.account.owner), data: Buffer.from(bytesOf(a.account.data)) } });
    const parsed = a => ({ pubkey: new PublicKey(a.pubkey), account: { ...a.account, owner: new PublicKey(a.account.owner) } });
    const by = f => (f.mint ? { mint: f.mint.toBase58() } : { programId: f.programId.toBase58() });
    conn.getProgramAccounts = async (id, c) => {
      const o = cfg(c); if (o.encoding && o.encoding !== 'base64') throw Error('only base64 here');
      const r = await legacy('getProgramAccounts', [id.toBase58(), { commitment: conn.commitment || 'confirmed', ...o, encoding: 'base64' }]);
      return o.withContext ? { context: r.context, value: r.value.map(raw) } : r.map(raw);
    };
    conn.getTokenAccountsByOwner = async (o, f, c) => { const r = await legacy('getTokenAccountsByOwner', [o.toBase58(), by(f), { commitment: conn.commitment || 'confirmed', ...cfg(c), encoding: 'base64' }]); return { context: r.context, value: r.value.map(raw) }; };
    conn.getParsedTokenAccountsByOwner = async (o, f, c) => { const r = await legacy('getTokenAccountsByOwner', [o.toBase58(), by(f), { commitment: c || conn.commitment || 'confirmed', encoding: 'jsonParsed' }]); return { context: r.context, value: r.value.map(parsed) }; };
    return conn;
  }
  return { programAccounts, tokenAccounts, holding, holdsAtLeast, mintAccounts, largest, asLegacy, patchConnection };
}
