// Optional sealing of every model call through an Apostille gateway (flagship3 SPEC §13, rollout track 1 "dogfood").
//
//   IA_APOSTILLE_BASE   the gateway's base URL (e.g. http://127.0.0.1:5891). Unset or empty: nothing changes, every provider is called
//                       directly, transcripts carry no `apostille` field.
//   IA_APOSTILLE_TAB    optional tab token, sent as the `Apostille-Tab` header (a lab gateway with APOSTILLE_OPEN=1 needs none). The
//                       token is bound to one program id and one cluster (its domain = the genesis hash). A notary serves a tab's
//                       paid calls only inside what it has reserved of the tab's deposit on chain: before the first call the operator
//                       fetches the notary's signed reservation (`GET <base>/reserve` with the token) and submits `reserve` (any fee
//                       payer; `apostille tab reserve`, or ensureReserve in @apostille/sdk). Without it the gateway answers 402
//                       `tab_reserve`, sends nothing to the provider, and the call fails here with that code in the message.
//
// With the base set, a provider call goes to that provider's sealed route on the gateway with the same body bytes and the same provider
// key header; the gateway forwards the bytes unchanged and returns the provider's answer unchanged, plus the Apostille headers. The
// adapter then reads the receipt view (`GET <base>/r/<id>`) and returns `apostille` (below), which the harness writes into the
// `assistant` entry as `body.apostille` (CONTRACT §6). A provider without a sealed route (the Vercel AI Gateway) is refused while the base
// is set, and an answer without `Apostille-Id` is an error: under this setting no turn goes out unsealed.
//
// `apostille` = { id, notary, grade, program_id, domain, salt, status, seq, index, leaf, promise_sig, issue_slot, request_commit,
//                 response_commit, receipt_hex } (hex / base58 / decimal strings as the gateway gives them; program_id and domain are
//                 what the notary signed its promise for, a verifier pins both itself; receipt_hex is absent only when the view could
//                 not be read, and anyone can fetch it later by id). The batch proof is not in the transcript: it exists only after the
//                 notary closes the batch, at `/r/<id>` and in the notary's log.
// `revealOf(entry)` rebuilds the two committed envelopes from an assistant entry, so the transcript alone recomputes both commits.

export const SEALED_PATH = {
  anthropic: () => '/anthropic/v1/messages',
  openai: () => '/openai/v1/chat/completions',
  xai: () => '/xai/v1/chat/completions',
  openrouter: () => '/openrouter/v1/chat/completions',
  google: model => `/google/v1beta/models/${encodeURIComponent(model)}:generateContent`,
};
const ENDPOINT = { anthropic: 'anthropic.messages', openai: 'chat.completions', xai: 'chat.completions', openrouter: 'chat.completions', google: 'google.generateContent' };
// the request headers the gateway commits (CONTRACT §4 of Apostille: semantic headers only), as these adapters send them
const SEMANTIC = { anthropic: { 'anthropic-version': '2023-06-01' } };

export function apostilleBase() {
  const b = String(process.env.IA_APOSTILLE_BASE || '').trim().replace(/\/+$/, '');
  return b || null;
}

/** Where a provider call goes: { url, headers, base } (base null = direct, unsealed). */
export function target(provider, directUrl, model) {
  const base = apostilleBase();
  if (!base) return { url: directUrl, headers: {}, base: null };
  const p = SEALED_PATH[provider];
  if (!p) throw Error(`apostille: no sealed route for provider ${provider} (unset IA_APOSTILLE_BASE to call it directly)`);
  const tab = String(process.env.IA_APOSTILLE_TAB || '').trim();
  return { url: base + p(model), headers: tab ? { 'apostille-tab': tab } : {}, base };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

const HINT = {
  tab_reserve: 'the notary holds no unspent reservation of this tab: GET <base>/reserve with the tab token and submit `reserve` (apostille tab reserve)',
  tab_empty: 'the tab has no free deposit left: top it up, then reserve',
  unsettled: 'too many unsettled calls on this tab: settle first',
  notary_inactive: 'the notary is not active on chain',
};
/** For an adapter's error message: ' [apostille <code>: <what to do>]' when the gateway itself refused the call (it sets
 *  `Apostille-Error` and sends nothing upstream), '' for a provider's own error passed through. */
export function refusal(res) {
  const code = res.headers.get('apostille-error');
  return code ? ` [apostille ${code}${HINT[code] ? ': ' + HINT[code] : ''}]` : '';
}

/** The receipt of one sealed answer (2xx). Throws when the answer is not sealed. */
export async function sealOf(base, res) {
  const h = k => res.headers.get(k) || undefined;
  const id = h('apostille-id');
  if (!id) throw Error('apostille: the gateway answer carries no Apostille-Id (not sealed)');
  const a = {
    id, notary: h('apostille-notary'), grade: h('apostille-grade'), salt: h('apostille-salt'), status: res.status,
    seq: h('apostille-seq'), index: h('apostille-index') !== undefined ? Number(h('apostille-index')) : undefined, leaf: h('apostille-leaf'),
    promise_sig: h('apostille-promise'), issue_slot: h('apostille-issue-slot'),
    request_commit: h('apostille-request-commit'), response_commit: h('apostille-response-commit'),
  };
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(`${base}/r/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(10_000) });
      if (r.ok) {
        const v = await r.json();
        if (a.leaf && v.leaf !== a.leaf) throw Error('apostille: the receipt view does not match the answer headers');
        Object.assign(a, { notary: v.notary, grade: v.grade, program_id: v.program_id, domain: v.domain, seq: String(v.seq), index: v.index, leaf: v.leaf,
          promise_sig: v.promise_sig, issue_slot: String(v.issue_slot), receipt_hex: v.receipt_hex });
        break;
      }
    } catch (e) { if (/does not match/.test(e.message)) throw e; }
    await sleep(250 * 2 ** i);
  }
  for (const k of Object.keys(a)) if (a[k] === undefined) delete a[k];
  return a;
}

/** The salt and the two envelopes the receipt commits to, rebuilt from an `assistant` transcript entry (CONTRACT §6) that carries
 *  `body.apostille`: { salt, request, response } as @apostille/sdk's verifyBundle takes it (`reveal`). */
export function revealOf(entry) {
  const b = entry.body || {};
  if (!b.apostille) return null;
  const provider = entry.provider;
  const endpoint = ENDPOINT[provider];
  if (!endpoint) throw Error(`apostille: no envelope rule for provider ${provider}`);
  const body = { ...b.request };
  if (endpoint !== 'google.generateContent') { delete body.stream; if (endpoint === 'chat.completions') delete body.stream_options; }
  const model = endpoint === 'google.generateContent' ? String(entry.model).slice(provider.length + 1) : b.request.model;
  return {
    salt: b.apostille.salt,
    request: { v: 1, provider, endpoint, model, headers: { ...(SEMANTIC[provider] || {}) }, query: {}, body },
    response: { v: 1, status: b.apostille.status ?? 200, body: b.response },
  };
}
