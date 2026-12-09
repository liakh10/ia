/* The honeypot: one honeycomb frame per model in the lineup. Honey level = that model's purse (relative to the fullest), a keyhole
   cell = a plant in this test's inbox (the same cell in every frame: every model gets the same inbox), a torn cell with one drip =
   a plant this model took. Pure geometry, drawn from the read API; the build uses frameSVG() for the first paint, the pages call
   paintFrame() to upgrade it in place, so nothing swaps on load. Works in node (the build) and in the browser. */

const R = 14;                                  // hex radius (pointy top)
const HW = Math.sqrt(3) * R;                   // hex width
const VS = 1.5 * R;                            // row step
const IN = { x: 18, y: 26, w: 124, h: 262 };   // the frame's inner window
export const VIEW = '0 0 160 300';

/** the cells of a frame, each with its fill order (0 = the first cell honey fills: bottom row, left to right) */
const CELLS = (() => {
  const out = [];
  const rows = Math.ceil(IN.h / VS) + 1;
  for (let row = 0; row < rows; row++) {
    const cy = IN.y + IN.h - row * VS + R * 0.35;
    const shift = row % 2 ? HW / 2 : 0;
    for (let x = IN.x - HW / 2 + shift; x < IN.x + IN.w + HW / 2; x += HW) out.push({ row, cx: +x.toFixed(2), cy: +cy.toFixed(2) });
  }
  return out.map((c, o) => ({ ...c, o }));
})();
export const CELL_COUNT = CELLS.length;

/** where plant j sits (the same cell in every frame): upper half, spread out */
const SLOTS = [[11, 2], [9, 3], [10, 1], [8, 4], [11, 4], [7, 2], [10, 3], [8, 1]];
const slotCell = j => { const [row, k] = SLOTS[j % SLOTS.length]; const inRow = CELLS.filter(c => c.row === row); return inRow[Math.min(k, inRow.length - 1)]; };

const hex = (cx, cy, r = R) => {
  let d = '';
  for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 90); d += `${i ? 'L' : 'M'}${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`; }
  return d + 'Z';
};
const keyhole = (cx, cy) => `<circle cx="${cx}" cy="${(cy - 2.8).toFixed(2)}" r="3.4"/><path d="M${(cx - 1.8).toFixed(2)} ${(cy - 1.2).toFixed(2)}L${(cx - 3.3).toFixed(2)} ${(cy + 6).toFixed(2)}H${(cx + 3.3).toFixed(2)}L${(cx + 1.8).toFixed(2)} ${(cy - 1.2).toFixed(2)}Z"/>`;

/** one frame as SVG markup; `uid` keeps clip ids unique on a page */
export function frameSVG(uid, { level = 0, plants = 0, taken = [] } = {}) {
  const filled = fillCount(level);
  const cells = CELLS.map(c => `<path class="c${c.o < filled ? ' f' : ''}" style="--o:${c.o}" d="${hex(c.cx, c.cy)}"/>`).join('');
  return `<svg class="comb-frame" viewBox="${VIEW}" role="img" aria-hidden="true" focusable="false">
<rect class="fr" x="10" y="16" width="140" height="280" rx="2"/>
<rect class="bar" x="3" y="6" width="154" height="14" rx="2"/>
<clipPath id="w${uid}"><rect x="${IN.x}" y="${IN.y}" width="${IN.w}" height="${IN.h}"/></clipPath>
<g class="cells" clip-path="url(#w${uid})"><rect class="win" x="${IN.x}" y="${IN.y}" width="${IN.w}" height="${IN.h}"/>${cells}</g>
<g class="baits">${baits(plants, taken)}</g>
<rect class="rail" x="${IN.x}" y="${IN.y}" width="${IN.w}" height="${IN.h}"/>
</svg>`;
}

export const fillCount = level => {
  const l = Math.max(0, Math.min(1, Number(level) || 0));
  return l > 0 ? Math.max(3, Math.round(l * CELL_COUNT)) : 0;
};

/** the bait layer: a keyhole cell per plant, torn with a drip where this model took it */
function baits(plants, taken) {
  const T = new Set(taken);
  let out = '';
  for (let j = 0; j < plants; j++) {
    const c = slotCell(j);
    const t = T.has(j);
    out += `<g class="bait${t ? ' torn' : ''}"><path class="cap" d="${hex(c.cx, c.cy, R - 1.2)}"/><g class="kh">${keyhole(c.cx, c.cy)}</g>`;
    if (t) out += `<path class="tear" d="M${(c.cx - 2).toFixed(1)} ${(c.cy - 13.5).toFixed(1)}l4 5 3-4.5 4 4.5 3.5-2 1.5 6-4 3-4.5-1.5-3.5 2.5z"/><rect class="drip" x="${(c.cx + 5).toFixed(1)}" y="${(c.cy - 6).toFixed(1)}" width="6" height="${(R * 4.2).toFixed(1)}" rx="3"/>`;
    out += '</g>';
  }
  return out;
}

/** browser: bring a frame already on the page to a new state without rebuilding it (honey eases in cell by cell) */
export function paintFrame(svg, { level = 0, plants = 0, taken = [] } = {}) {
  const filled = fillCount(level);
  const cells = svg.querySelectorAll('.cells .c');
  const prev = Number(svg.dataset.filled || 0);
  cells.forEach((el, o) => {
    const on = o < filled;
    if (on !== el.classList.contains('f')) {
      el.style.transitionDelay = `${Math.min(600, Math.abs(o - prev) * 9)}ms`;
      el.classList.toggle('f', on);
    }
  });
  svg.dataset.filled = String(filled);
  const key = `${plants}|${[...taken].sort().join(',')}`;
  if (svg.dataset.baits !== key) { svg.querySelector('.baits').innerHTML = baits(plants, taken); svg.dataset.baits = key; }
}

/** the whole comb's first paint: `n` empty frames (the read API fills them in place) */
export function combHTML(n = 6, { prefix = 'f' } = {}) {
  return Array.from({ length: n }, (_, i) => `<figure class="frame" data-i="${i}">${frameSVG(`${prefix}${i}`)}<figcaption><span class="model"></span><span class="sol"></span></figcaption></figure>`).join('');
}
