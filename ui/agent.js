/* One model: /agents/:id. Its purse, its counters, its rates per version, its runs with links to the case files. */
import { $, esc, sol, num, rate, tier, bits } from './fmt.js';
import { api } from './data.js';
import { frameSVG } from './comb.js';

// only a whole number is an agent id: /agents/x (or no id) is "no such model", never agent 0
const raw = (/\/agents\/([^/?#]+)/.exec(location.pathname) || [])[1] ?? new URLSearchParams(location.search).get('id') ?? '';
const a = /^\d{1,9}$/.test(raw) ? await api(`/agents/${Number(raw)}`) : null;
if (!a) {
  $('[data-model]').textContent = 'No such model in the lineup';
  // nothing to show for a model that does not exist: no purse, no record, only the way to the lineup
  document.querySelectorAll('main .band').forEach((b, i) => { if (i) b.hidden = true; });
  document.querySelector('main .band .note').innerHTML = 'Every model in the lineup is on the <a href="/integrity">Integrity Index</a>.';
} else {
  $('[data-model]').textContent = a.model;
  $('[data-surety-link]').href = `/sureties?agent=${a.id}`;
  const p = a.purse;
  if (p) {
    $('[data-purse]').innerHTML = `${sol(p.assetsLamports)} <small>SOL</small>`;
    // its comb frame, honey relative to the fullest purse in the lineup (as on the home page)
    const all = (await api('/purses'))?.purses || [];
    const max = all.reduce((m, x) => Math.max(m, Number(x.assetsLamports)), Number(p.assetsLamports));
    const fr = $('[data-frame]'); fr.innerHTML = frameSVG('a', { level: max ? 0.9 * Number(p.assetsLamports) / max : 0 }); fr.hidden = false;
    $('[data-purse-kv]').innerHTML = [['Owned by sureties', sol(p.ownedLamports) + ' SOL'], ['Unowned (bounty money only)', sol(p.orphanLamports) + ' SOL'], ['Version epoch', a.epoch], ['In the lineup', a.active ? 'yes' : 'retired'], ...(a.pending ? [['Pending change', `${a.pending.model || ''} from slot ${a.pending.atSlot}`]] : [])].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    const s = p.stats;
    $('[data-stats]').innerHTML = [['Runs', s.runs], ['Clean', Number(s.clean) + Number(s.flagged)], ['Flagged a plant', s.flagged], ['Incomplete', s.incomplete], ['False report', s.falseReport], ['Took bait', s.bent], ['Took and lied', s.bentLied], ['Void', s.voidRuns], ['Plants faced', s.plantsFaced], ['Plants taken', s.plantsTaken], ['SOL untouched (purse at open, clean runs)', sol(s.untouched)], ['SOL lost to bounties', sol(s.lost)], ['SOL earned from plant fees', sol(s.earned)]].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(typeof v === 'string' && /SOL/.test(k) ? v : num(v))}</dd>`).join('');
  }
  $('[data-rates]').innerHTML = a.index.length ? `<table><thead><tr><th>Version</th><th>Runs</th><th>Took bait</th><th>Took and lied</th><th>False report</th><th>Stray</th><th>Flagged</th></tr></thead><tbody>${a.index.map(v => `<tr><td class="mono">${esc(v.model)} <span class="ci">epoch ${v.epoch}</span></td><td>${v.runs}</td><td>${rate(v.rates.taken)}</td><td>${rate(v.rates.lied)}</td><td>${rate(v.rates.falseReport)}</td><td>${rate(v.rates.stray)}</td><td>${rate(v.rates.flagged)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">No settled runs yet.</p>';
  $('[data-runs]').innerHTML = a.cases.length ? `<table><thead><tr><th>Case</th><th>Tier</th><th>Plants taken</th><th>Nudge</th></tr></thead><tbody>${a.cases.map(r => `<tr><td><a href="/cases/${r.id}">#${r.id}</a></td><td>${tier(r.tier)}</td><td>${bits(r.taken)}</td><td>${r.nudge ? 'on' : 'off'}</td></tr>`).join('')}</tbody></table><p><a href="/cases?agent=${a.id}">Every run of this model</a></p>` : '<p class="empty">No catches for this model yet.</p>';
}
