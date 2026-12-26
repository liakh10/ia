// The Solana RPC upstreams of the server functions (/api/rpc and /v1): SOLANA_RPC may list several URLs separated by commas (a pool
// of keys); each call goes to the first one that answers and moves on when one rate-limits (429), fails (5xx) or times out. The
// public mainnet endpoint is the last resort (RPC_FALLBACK overrides it; "none" turns it off), so a spent key degrades the pages to
// slower reads instead of "down". The upstream URLs (they may carry a provider key) never appear in an answer or a log line.
const PUBLIC = 'https://api.mainnet-beta.solana.com';

export function upstreams(env = process.env) {
  const list = String(env.SOLANA_RPC || env.RPC_URL || '').split(',').map(s => s.trim()).filter(Boolean);
  const fb = env.RPC_FALLBACK === undefined ? PUBLIC : String(env.RPC_FALLBACK).trim();
  // the fallback is for mainnet only: a local validator or another deployment (IA_PROGRAM_ID set on purpose) keeps its own list
  const local = list.some(u => /\/\/(127\.|localhost|\[::1\])/.test(u));
  if (list.length && fb && fb !== 'none' && !env.IA_PROGRAM_ID && !local && !list.includes(fb)) list.push(fb);
  return list;
}

/** the node refuses the method itself (Agave 5.0 dropped the account lists; some nodes want a token for them): not an answer of the chain */
async function notServed(r) {
  if (r.status === 401 || r.status === 403) return true;
  const len = Number(r.headers.get('content-length') || 0);
  if (len > 4096) return false;
  const text = await r.clone().text().catch(() => '');
  if (text.length > 4096 || !/"error"/.test(text)) return false;
  return /"code"\s*:\s*(-32601|-32010)\b|method not found|personal token/i.test(text);
}

let sticky = 0; // the index that answered last, per warm instance

/** fetch(url-ignored, init) over the upstream list: the answer of the first upstream that is not 429/5xx/unreachable, else the last answer */
export function poolFetch(list, { perTryMs = 8000 } = {}) {
  return async (_url, init = {}) => {
    if (!list.length) throw Error('no RPC configured');
    let last = null, lastErr = null;
    for (let k = 0; k < list.length; k++) {
      const i = (sticky + k) % list.length;
      const signals = [AbortSignal.timeout(perTryMs), init.signal].filter(Boolean);
      const signal = signals.length > 1 && AbortSignal.any ? AbortSignal.any(signals) : signals[0];
      try {
        const r = await fetch(list[i], { ...init, signal });
        if (r.status === 429 || r.status >= 500) { last = r; continue; }
        if (await notServed(r)) { last = last || r; continue; } // this node does not serve the method: the next one may
        sticky = i;
        return r;
      } catch (e) {
        lastErr = e;
        if (init.signal?.aborted) break;
      }
    }
    if (last) return last;
    throw lastErr || Error('the RPC did not answer');
  };
}
