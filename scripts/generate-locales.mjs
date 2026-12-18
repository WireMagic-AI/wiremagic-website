/**
 * @file generate-locales — Generate static translations and reciprocal English alternates.
 * @module website/scripts
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCALES, ROUTES } from './i18n/manifest.mjs';
import { renderBmpr } from './i18n/marketing.mjs';
import { copy, downloadCta, renderPage, alternateLinks, readDownloads } from './i18n/render.mjs';
import { homeCopy, renderHome } from './site/home.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const drift = [];

function shape(value) {
  if (Array.isArray(value)) return value.map(shape);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, shape(value[k])]));
  if (typeof value !== 'string' || !value.trim()) throw new Error('Translation values must be nonempty strings.');
  return 'string';
}
for (const { code } of LOCALES) {
  if (JSON.stringify(shape(copy[code])) !== JSON.stringify(shape(copy.en))) {
    throw new Error(`Missing or unexpected translation keys in ${code}.`);
  }
  if (JSON.stringify(shape(homeCopy(code))) !== JSON.stringify(shape(homeCopy('en')))) {
    throw new Error(`Missing or unexpected home page keys in ${code}.`);
  }
}
function save(relative, expected) {
  const path = resolve(root, relative);
  if (existsSync(path) && readFileSync(path, 'utf8') === expected) return;
  drift.push(relative);
  if (!check) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, expected); }
}
const downloads = readDownloads(readFileSync(resolve(root, 'download/index.html'), 'utf8'));
// The home page of every language, English included, comes from one template.
for (const { code } of LOCALES) save(`${code === 'en' ? '' : `${code}/`}index.html`, renderHome(code));
for (const route of ROUTES.filter(route => route !== '')) {
  const file = `${route ? `${route}/` : ''}index.html`;
  let english = readFileSync(resolve(root, file), 'utf8');
  const block = `<!-- language-alternates:start -->\n    ${alternateLinks(route)}\n    <!-- language-alternates:end -->`;
  const marker = /<!-- language-alternates:start -->[\s\S]*?<!-- language-alternates:end -->/;
  english = marker.test(english) ? english.replace(marker, block) : english.replace(/(<link\s+rel="canonical"[^>]*\/?>)/, `$1\n    ${block}`);
  if (!english.includes(block)) throw new Error(`Missing canonical anchor in ${file}`);
  if (route === 'bmpr-import') {
    // Use the same case study and FAQ for the English original and all translations.
    const main = renderBmpr('en', copy.en, downloadCta);
    english = english.replace(/<main id="main">[\s\S]*?<\/main>/, () => `<main id="main">\n    ${main}\n    </main>`);
    if (!english.includes(main)) throw new Error('Missing BMPR main content');
    english = english.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/, (_, open, raw, end) => {
      const graph = JSON.parse(raw);
      const faq = graph['@graph'].find(node => node['@type'] === 'FAQPage');
      faq.mainEntity = copy.en.marketing.bmprFaq.map(([name,text]) => ({
        '@type':'Question', name, acceptedAnswer:{'@type':'Answer',text}
      }));
      return open + '\n' + JSON.stringify(graph,null,2).replace(/</g, '\\u003c') + '\n    ' + end;
    });
  }
  save(file, english);
  for (const { code } of LOCALES.filter(l => l.code !== 'en')) save(`${code}/${file}`, renderPage(code, route, downloads));
}
if (check && drift.length) {
  console.error(`Localization output is stale. Run npm run i18n:\n${drift.join('\n')}`);
  process.exitCode = 1;
} else console.log(check ? 'Static translations are up to date.' : `Updated ${drift.length} localized/alternate pages.`);
