/**
 * @file page — What every generated content page shares: head, scripts, breadcrumbs, output.
 * @module website/scripts/site
 *
 * The header and footer come from the same builders that keep the hand-written pages in sync, so
 * a generated page cannot drift from them. Asset versions are written here once.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildFooter } from '../sync-footers.mjs';
import { buildHeader } from '../sync-headers.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const SITE = 'https://wiremagic.ai';
const VERSIONS = { styles: '20261120a', brand: '20261124a', content: '20261120a', analytics: '20261120a', site: '20261013m', language: '20261013b' };

export const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const e = escapeHtml;
export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
export const longDate = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The relative prefix that leads from a page directory such as `gallery/sqlite` to the site root. */
export const up = (path) => '../'.repeat(path.split('/').length);

export const crumbs = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, item], index) => ({ '@type': 'ListItem', position: index + 1, name, item }))
});

/**
 * Everything up to and including the shared header. `styles` names extra stylesheets in assets/
 * (without the extension); `image` is an absolute URL with its pixel size.
 */
export function pageTop({ title, description, path, image, styles = [], graph, ogType = 'article', feed }) {
  const prefix = up(path);
  const structured = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/^/gm, '      ');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${e(title)}</title>
    <meta name="description" content="${e(description)}" />
    <meta name="author" content="Yibi AI LLC" />
    <link rel="canonical" href="${SITE}/${path}/" />${feed ? `\n    <link rel="alternate" type="application/atom+xml" title="${e(feed.title)}" href="${e(feed.href)}" />` : ''}
    <link rel="icon" href="${prefix}assets/search-favicon-96.png" type="image/png" sizes="96x96" />
    <link rel="icon" href="${prefix}assets/search-favicon.svg" type="image/svg+xml" sizes="any" />
    <link rel="apple-touch-icon" href="${prefix}assets/apple-touch-icon.png" sizes="180x180" />
    <meta property="og:type" content="${ogType}" />
    <meta property="og:site_name" content="WireMagic" />
    <meta property="og:url" content="${SITE}/${path}/" />
    <meta property="og:title" content="${e(title)}" />
    <meta property="og:description" content="${e(description)}" />
    <meta property="og:image" content="${image.url}" />
    <meta property="og:image:width" content="${image.width}" />
    <meta property="og:image:height" content="${image.height}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@WireMagic_AI" />
    <meta name="twitter:image" content="${image.url}" />
    <link rel="stylesheet" href="${prefix}assets/styles.css?v=${VERSIONS.styles}" />
    <link rel="stylesheet" href="${prefix}assets/brand-refresh.css?v=${VERSIONS.brand}" />
${styles.map((name) => `    <link rel="stylesheet" href="${prefix}assets/${name}.css?v=${VERSIONS.content}" />`).join('\n')}
    <script type="application/ld+json">
${structured}
    </script>
  </head>
  <body>
    <a class="skip-link" href="#main">Skip to content</a>
    ${buildHeader(path)}
`;
}

/** The shared footer and the site's scripts, in the order the analytics checks require. */
export function pageBottom(path) {
  const prefix = up(path);
  return `    ${buildFooter(prefix)}

    <script src="/assets/site-language.js?v=${VERSIONS.language}"></script>
    <script src="${prefix}assets/site-config.js"></script>
    <script src="${prefix}assets/analytics.js?v=${VERSIONS.analytics}"></script>
    <script src="${prefix}assets/purchase-pricing.js"></script>
    <script src="${prefix}assets/site.js?v=${VERSIONS.site}"></script>
  </body>
</html>
`;
}

/** The standard download button, carrying the attributes the site's scripts and analytics read. */
export function downloadCta(path, label = 'Download for free') {
  const href = `${up(path)}download/`;
  return `<a class="button button-primary" href="${href}" data-purchase-cta data-purchase-href="${href}" data-purchase-label="${e(label)}" data-early-access-href="${href}" data-early-access-label="${e(label)}">${e(label)}</a>`;
}

/**
 * Replace a generated block in assets/analytics.js. Each generated section owns the lines between
 * its own pair of markers, so sections cannot overwrite one another's page surfaces.
 */
export function withSurfaces(analyticsSource, name, lines) {
  const start = `    // ${name}-surfaces:start (written by scripts/site/${name}.mjs)`;
  const end = `    // ${name}-surfaces:end`;
  const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const block = new RegExp(`${escaped(start)}[\\s\\S]*?${escaped(end)}`);
  if (!block.test(analyticsSource)) throw new Error(`assets/analytics.js has no ${name}-surfaces block`);
  return analyticsSource.replace(block, [start, ...lines, end].join('\n'));
}

/** Write files that changed, or in check mode report them. Returns the stale paths. */
export function writeOutputs(files, check, root = ROOT) {
  const stale = [];
  for (const [relative, expected] of files) {
    const path = join(root, relative);
    if (existsSync(path) && statSync(path).isFile() && readFileSync(path, 'utf8') === expected) continue;
    stale.push(relative);
    if (!check) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, expected);
    }
  }
  return stale;
}
