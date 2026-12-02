/* Docs pages: the outline follows the reading position; on a phone the section list starts folded. Before the site has its domain
   the build leaves {{ORIGIN}} in API examples; it becomes the address this page is served from. */
import { $$ } from './fmt.js';
for (const root of $$('[data-docs]')) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.includes('{{ORIGIN}}')) n.nodeValue = n.nodeValue.replaceAll('{{ORIGIN}}', location.origin);
  for (const a of root.querySelectorAll('a[href]')) { const h = a.getAttribute('href'); if (/\{\{ORIGIN\}\}|%7B%7BORIGIN%7D%7D/.test(h)) a.setAttribute('href', h.replace(/\{\{ORIGIN\}\}|%7B%7BORIGIN%7D%7D/g, location.origin)); }
}
const links = $$('.docs-toc a');
const heads = links.map(a => document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter(Boolean);
if (heads.length && 'IntersectionObserver' in window) {
  const vis = new Set();
  const io = new IntersectionObserver(es => {
    for (const e of es) e.isIntersecting ? vis.add(e.target) : vis.delete(e.target);
    const first = heads.find(h => vis.has(h));
    if (first) links.forEach(a => a.classList.toggle('on', a.hash === '#' + first.id));
  }, { rootMargin: '-72px 0px -60% 0px' });
  heads.forEach(h => io.observe(h));
}
if (matchMedia('(max-width: 860px)').matches) $$('.docs-pick').forEach(d => d.removeAttribute('open'));
