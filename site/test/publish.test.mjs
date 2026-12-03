// node --test site/test/publish.test.mjs
// The pages leave one topic out (site/publish-filter.mjs): every built page is scanned for it, the build is current and
// clean, the report sources are still whole, and the filter drops exactly what it says it drops. No server, no chain.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { filterMarkdown, filterCommit, hiddenIds, CLOSE_RE, BAN_RE } from '../publish-filter.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
/** every page the build writes: the root pages, /docs and /reports */
const built = () => [
  ...fs.readdirSync(ROOT).filter(f => f.endsWith('.html')),
  ...['docs', 'reports'].flatMap(d => fs.readdirSync(path.join(ROOT, d), { recursive: true }).filter(f => String(f).endsWith('.html')).map(f => `${d}/${f}`)),
];
const said = s => { const m = BAN_RE.exec(s); return m ? s.slice(Math.max(0, m.index - 60), m.index + 60).replace(/\s+/g, ' ') : null; };

test('copy: no built page talks about ending the project (text, attributes and anchors alike)', () => {
  const pages = built();
  assert.ok(pages.length >= 35, `only ${pages.length} pages found`);
  for (const p of pages) assert.equal(said(read(p)), null, `${p} says it`);
});

test('copy: the scripts that fill the pages do not say it either', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'ui')).filter(f => /\.(js|css)$/.test(f))) assert.equal(said(read(`ui/${f}`)), null, `ui/${f} says it`);
});

test('build: the committed pages are current and pass the copy rules (the changelog is built from the history, filtered)', () => {
  const out = execFileSync('node', ['site/build.mjs', '--check'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.match(out, /checked \d+ files \(0 differ\)/);
});

test('reports: the sources are whole, the hidden findings are not published, every other finding is', () => {
  const src = fs.readdirSync(path.join(ROOT, 'reports')).filter(f => f.endsWith('.md')).map(f => read(`reports/${f}`));
  assert.ok(src.some(s => CLOSE_RE.test(s)), 'the report sources no longer hold what the filter is for: check they were not edited');
  const hidden = hiddenIds(src);
  assert.deepEqual(hidden.sort(), ['IA-22', 'IA-23']);
  const audit = read('reports/audit.html');
  for (const id of hidden) assert.doesNotMatch(audit + read('reports/program.html') + read('reports/fuzz.html') + read('changelog.html'), new RegExp(`\\b${id}\\b`, 'i'));
  const ids = [...new Set(read('reports/audit.md').match(/^\| IA-\d{2} /gm).map(s => s.slice(2).trim()))].filter(id => !hidden.includes(id));
  assert.ok(ids.length >= 20);
  for (const id of ids) assert.match(audit, new RegExp(`\\b${id}\\b`), `${id} is missing from /reports/audit`);
});

test('links: no page links to an unfiltered source (a report or doc file, here or on GitHub)', () => {
  for (const p of built()) {
    for (const m of read(p).matchAll(/href="([^"]+)"/g)) assert.doesNotMatch(m[1], /(?:reports|docs-src)\/[\w-]+\.md|CHANGELOG\.md|CONTRACT\.md/, `${p} links to ${m[1]}`);
  }
});

test('publish filter: sections, findings, columns, rows, items, clauses, sentences and code lines about it go; the rest stays', () => {
  const src = ['# R', 'Round 4 fuzzed more (rotation, the whole closing path) and re-tested `aaa` (IA-20) and `bbb` (IA-97).', '',
    '## Round 2: lives, CPI, wind-down', 'Kept sentence one. The wind-down runs last. It pays everyone. Kept sentence two; wind-down returned 3 SOL of it.',
    '`act` writes numbers; the only moves are `settle`, `claim` and the closing calls, none of which a key signs.', '',
    '| id | what | D closing | status |', '|---|---|---|---|', '| IA-01 | fine | 4 | fixed; wind-down clean |', '| IA-97 | `close_config` refused | 5 | open |', '| rehearsal (init, day one, wind-down) | pause, closing | 6 | ok |', '',
    '- **S**: before plants, after plants and while closing; it moves the rest.', '- **D**: closing mid-round: every call stops.', '  - a child of D', '- 2026-11-25 unit=8/8 closing=7/7', '',
    '```', 'run a', 'run b   # rotation, closing (it closes the program)', 'node wind-down.mjs', '```', '',
    '### IA-97 Low: a Surety could outlive close_config', 'gone', '#### details', 'gone too', '### IA-98 Medium: kept', 'Related: IA-07, IA-97 (x). Counts: Low 2 (IA-20, IA-97 fixed).'].join('\n');
  const ids = hiddenIds([src]);
  assert.deepEqual(ids, ['IA-97']);
  const md = filterMarkdown(src, ids);
  assert.doesNotMatch(md, BAN_RE);
  assert.doesNotMatch(md, /IA-97|gone|child of D|pays everyone|the only moves|\| 4 \|/);
  for (const kept of ['Round 4 fuzzed more (rotation) and re-tested `aaa` (IA-20) and `bbb`.', '## Round 2: lives, CPI', 'Kept sentence one. Kept sentence two.', '`act` writes numbers.',
    '| id | what | status |', '| IA-01 | fine | fixed |', '| rehearsal (init, day one) | pause | ok |', '- **S**: before plants, after plants; it moves the rest.', '- 2026-11-25 unit=8/8', 'run a\nrun b   # rotation\n```',
    '### IA-98 Medium: kept', 'Related: IA-07. Counts: Low 2 (IA-20 fixed).']) assert.ok(md.includes(kept), `lost: ${kept}\n---\n${md}`);
  // text that never mentions it comes out byte for byte
  const plain = '# T\n\nA paragraph\nover two lines.\n\n- an item\n  that continues\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
  assert.equal(filterMarkdown(plain), plain);
});

test('publish filter: commit subjects for /changelog', () => {
  assert.equal(filterCommit('program: a program closed for good reads as closed (wind-down says so); rehearsal 20/21 -> fixed'), '');
  assert.equal(filterCommit('program: IA-97 (close_agent needs 0); suite checks it', ['IA-97']), '');
  assert.equal(filterCommit('fuzz: lifecycle fuzzer (rotation, spill, the whole closing path), IA-20 and IA-97 proven fixed; reports updated', ['IA-97']), 'fuzz: lifecycle fuzzer (rotation, spill), IA-20 proven fixed; reports updated');
  assert.equal(filterCommit('site: trust points (IA-13 runner key; IA-97 orphan fees at closing; known issues IA-04), CPI note', ['IA-97']), 'site: trust points (IA-13 runner key; known issues IA-04), CPI note');
  assert.equal(filterCommit('site: plant window closes on time; closed ledger wording'), 'site: plant window closes on time; closed ledger wording');
  assert.equal(filterCommit('site: build-time publish filter for /reports (site/publish-filter.mjs); tests x2'), '');
});
