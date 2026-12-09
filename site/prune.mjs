#!/usr/bin/env node
// The last step of the Vercel build (vercel.json buildCommand): the site is served from the repository root, so whatever is
// left there after the build is public. The build inputs have done their work by now and are removed from the build
// directory; what never has to reach Vercel at all is in .vercelignore.
//   node site/prune.mjs --after-build    on Vercel (VERCEL=1)        : remove the paths below
//   node site/prune.mjs                  anywhere else: print what would go and remove nothing
// Kept: the built pages, robots.txt and sitemap.xml (written by site/build.mjs), ui/, config.js, favicon.ico, film/, api/ and what its
// functions load (sdk/dist, indexer, mcp, registry/dist, registry/idl, node_modules). --after-build fails if a kept build output is missing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** build inputs only: the page sources and their build, the IDL the build copies to ui/, the verifier bundle's sources and the
 *  packages it was built with (the bundle is self-contained; @vercel/blob, its one external, is the root package's) */
export const PRUNE = ['site', 'docs-src', 'program', 'log', 'replay', 'registry/src', 'registry/scripts', 'registry/tsconfig.json', 'registry/node_modules'];
/** build outputs at the root that must survive the prune (and exist): checked after it runs */
export const KEEP = ['index.html', '404.html', 'robots.txt', 'sitemap.xml'];
/** in these directories only the sources go, the built pages stay */
export const PRUNE_FILES = [['reports', /\.md$/]];

export function prune(root, { dry = false } = {}) {
  const gone = [];
  for (const p of PRUNE) {
    const f = path.join(root, p);
    if (!fs.existsSync(f)) continue;
    gone.push(p);
    if (!dry) fs.rmSync(f, { recursive: true, force: true });
  }
  for (const [dir, re] of PRUNE_FILES) {
    const d = path.join(root, dir);
    if (!fs.existsSync(d)) continue;
    for (const name of fs.readdirSync(d)) {
      if (!re.test(name)) continue;
      gone.push(`${dir}/${name}`);
      if (!dry) fs.rmSync(path.join(d, name));
    }
  }
  return gone;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const live = process.argv.includes('--after-build') && process.env.VERCEL === "1";
  const gone = prune(root, { dry: !live });
  // the build writes these at the root; a deploy without them would serve the HTML 404 page in their place
  const missing = KEEP.filter(p => !fs.existsSync(path.join(root, p)));
  if (missing.length) { console.error(`build output missing: ${missing.join(', ')}`); process.exit(1); }
  console.log(`${live ? 'removed from the build directory' : 'not a Vercel build, nothing removed; would remove'}: ${gone.join(', ') || 'nothing'}`);
}
