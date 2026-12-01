#!/usr/bin/env node
// Turn a saved Maps page (debug/*.html) into a small test fixture: only the
// results list, with tracking attributes and session params removed.
//   node scripts/make-fixture.mjs debug/explore-desktop.html test/fixtures/desktop-feed.html [--articles]
import { readFile, writeFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';

const [src, dest] = process.argv.slice(2);
const { document } = parseHTML(await readFile(src, 'utf8'));
let body;
const feed = document.querySelector('div[role="feed"]');
if (feed && !process.argv.includes('--articles')) body = feed.outerHTML;
else body = `<div>${[...document.querySelectorAll('[role="article"]')].map((a) => a.outerHTML).join('\n')}</div>`;
body = body
  .replace(/\s(jslog|jsaction|data-[a-z-]+)="[^"]*"/g, '')
  .replace(/<svg[\s\S]*?<\/svg>/g, '')
  .replace(/([?&](?:amp;)?)(g_ep|gclid|ai|authuser)=[^&"]*/g, '$1$2=REMOVED')
  .replace(/<img[^>]*>/g, '');
await writeFile(dest, `<!doctype html><html><body>\n${body}\n</body></html>\n`, 'utf8');
console.log(`Wrote ${dest} (${body.length} chars)`);
