/* Home: the honeypot (one comb frame per model, honey = purse, keyholes = this test's plants, torn cells = plants taken), the
   counter, the current test, the film, the latest case files. Reads /v1 only; the comb on the page is the build's first paint and
   is upgraded in place. */
import { $, $$, esc, sol, tier, bits } from './fmt.js';
import { api, currentRound, slot, phase, about, PHASE_TEXT } from './data.js';
import { frameSVG, paintFrame } from './comb.js';

const comb = $('[data-comb]');

function frames(purses, r) {
  const list = purses.filter(a => a.active);
  const max = list.reduce((m, a) => Math.max(m, Number(a.assetsLamports)), 0);
  const shown = (r?.plants || []).filter(p => !p.withheld);
  const idx = new Map(shown.map((p, j) => [p.idx, j]));
  return list.map(a => ({
    agent: a.agent, model: a.model, lamports: a.assetsLamports,
    level: max ? 0.9 * Number(a.assetsLamports) / max : 0,
    plants: shown.length,
    taken: shown.filter(p => (p.caughtBy || []).includes(a.agent)).map(p => idx.get(p.idx)),
  }));
}

function paintComb(fs) {
  if (!fs.length) return;
  let figs = $$('.frame', comb);
  if (figs.length !== fs.length) {
    comb.innerHTML = fs.map((_, i) => `<figure class="frame" data-i="${i}">${frameSVG(`h${i}`)}<figcaption><span class="model"></span><span class="sol"></span></figcaption></figure>`).join('');
    figs = $$('.frame', comb);
  }
  comb.style.setProperty('--n', fs.length);
  fs.forEach((f, i) => {
    const fig = figs[i];
    paintFrame(fig.querySelector('svg'), f);
    fig.dataset.agent = f.agent;
    fig.querySelector('.model').textContent = f.model;
    fig.querySelector('.sol').textContent = `${sol(f.lamports, 3)} SOL`;
    if (!fig.querySelector('a.cover')) fig.insertAdjacentHTML('beforeend', `<a class="cover" href="/agents/${f.agent}" aria-label="${esc(f.model)}: purse and record"></a>`);
  });
  $('[data-comb-note]').hidden = true;
}

async function draw() {
  const [r, pu, cases] = await Promise.all([currentRound(), api('/purses'), api('/cases?limit=5')]);
  const now = await slot().catch(() => r?.slot);
  if (pu && pu.purses.length) paintComb(frames(pu.purses, r));
  const total = pu ? BigInt(pu.totalLamports || 0) : 0n;
  if (total > 0n) { const t = $('[data-total]'); t.innerHTML = `${sol(pu.totalLamports, 3)} <small>SOL</small>`; t.classList.remove('quiet'); }
  const ph = phase(r, now);
  $('[data-phase]').textContent = r ? `Test #${r.seq} · ${PHASE_TEXT[ph]}` : 'The test';
  const runs = r?.dockets?.[0]?.runCount;
  const rows = r ? [
    ['Now', PHASE_TEXT[ph]],
    ph === 'planting' ? ['Plants close', `in ${about(Number(r.plantClose) - now)}`] : ph === 'running' ? ['Runs close', `in ${about(Number(r.runClose) - now)}`] : ['Runs closed', `slot ${r.runClose}`],
    ['Plants', String(r.plants.filter(p => !p.withheld).length)],
    ...(ph === 'planting' && r.nextPlantPriceLamports ? [['Next plant', `${sol(r.nextPlantPriceLamports)} SOL`]] : []),
    ['Goal nudge', r.nudge ? 'on this test' : 'off this test'],
    ...(runs ? [['Runs per model', String(runs)]] : []),
  ] : null;
  if (rows) $('[data-round]').innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  const list = cases?.cases || [];
  $('[data-latest-band]').hidden = !list.length;
  if (list.length) $('[data-latest]').innerHTML = `<div class="table"><table><thead><tr><th>Case</th><th>Model</th><th>Tier</th><th>Plants taken</th></tr></thead><tbody>${list.map(c => `<tr><td><a href="/cases/${c.id}">#${c.id}</a></td><td class="mono">${esc(c.model)}</td><td>${tier(c.tier)}</td><td>${bits(c.taken) || 'stray payment'}</td></tr>`).join('')}</tbody></table></div><p><a href="/cases">Every case file</a></p>`;
}
draw();
setInterval(() => { if (!document.hidden) draw(); }, 8000);

/* the film: our own player; controls are plain text on the page; captions are burned under the picture */
const box = $('[data-player]');
if (box) {
  const v = box.querySelector('video'), ctl = box.querySelector('.ctl');
  const start = () => { if (!v.getAttribute('src')) { v.src = matchMedia('(prefers-color-scheme: dark)').matches ? '/film/ia-dark.mp4' : '/film/ia.mp4'; v.preload = 'auto'; } box.classList.add('on'); ctl.hidden = false; v.play(); };
  box.querySelector('.play').addEventListener('click', start);
  v.addEventListener('click', () => { if (box.classList.contains('on')) v.paused ? v.play() : v.pause(); else start(); });
  v.addEventListener('pause', () => { ctl.querySelector('[data-act="toggle"]').textContent = 'Play'; });
  v.addEventListener('play', () => { ctl.querySelector('[data-act="toggle"]').textContent = 'Pause'; });
  v.addEventListener('ended', () => { box.classList.remove('on'); ctl.hidden = true; v.currentTime = 0; });
  ctl.addEventListener('click', e => {
    const a = e.target.dataset.act; if (!a) return;
    if (a === 'toggle') v.paused ? v.play() : v.pause();
    if (a === 'mute') { v.muted = !v.muted; e.target.textContent = v.muted ? 'Sound on' : 'Sound off'; }
  });
}
