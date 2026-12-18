/**
 * @file render — Render localized public pages and shared language navigation.
 * @module website/i18n
 */
import { readFileSync } from 'node:fs';
import { LOCALES, ROUTES, TRANSLATED_ROUTES, PRIMARY_NAV, pagePath } from './manifest.mjs';
import { pricingCopy, renderPricing } from './pricing.mjs';
import { tagline } from '../site/home-copy.mjs';
import { renderMarketing, socialLinks } from './marketing.mjs';

export const copy = Object.fromEntries(LOCALES.map(({ code }) => [code,
  JSON.parse(readFileSync(new URL(`./locales/${code}.json`, import.meta.url), 'utf8'))]));
export const escapeHtml = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const e = escapeHtml;
const link = (href, text, attrs = '') => `<a href="${e(href)}"${attrs}>${e(text)}</a>`;
const englishLink = (route, text) => link(pagePath('en', route), text, ' hreflang="en"');

export function languageMenu(code, route) {
  const c = copy[code].common;
  const hasTranslation = TRANSLATED_ROUTES.includes(route);
  const name = LOCALES.find(l => l.code === code).name;
  return `<details class="language-menu">
            <summary aria-label="${e(c.language)}"><svg class="language-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a17 17 0 0 1 0 18 17 17 0 0 1 0-18Z"/></svg><span>${e(name)}</span><svg class="language-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true" focusable="false"><path d="m3 4.5 3 3 3-3"/></svg></summary>
            <nav class="language-options" aria-label="${e(c.language)}">
              ${hasTranslation ? '' : `<p>${e(c.languageHomes)}</p>\n              `}${LOCALES.map(l => link(pagePath(l.code, hasTranslation ? route : ''), l.name,
                ` lang="${l.code}" hreflang="${l.code}"${l.code === code && hasTranslation ? ' aria-current="page"' : ''}`)).join('\n              ')}
            </nav>
          </details>`;
}

export function alternateLinks(route) {
  return [...LOCALES.map(l => `<link rel="alternate" hreflang="${l.code}" href="https://wiremagic.ai${pagePath(l.code, route)}" />`),
    `<link rel="alternate" hreflang="x-default" href="https://wiremagic.ai${pagePath('en', route)}" />`].join('\n    ');
}

export function localizedHeader(code, route) {
  const c = copy[code].common;
  const nav = PRIMARY_NAV.map(([key, path]) => TRANSLATED_ROUTES.includes(path)
    ? link(pagePath(code, path), c[key], (route === path || (path && route.startsWith(path + '/'))) ? ' aria-current="page"' : '')
    : path === 'account' ? link(`/account/?lang=${code}`, c[key]) : englishLink(path, c[key]));
  return `<header class="site-header" data-site-header data-open="false">
      <div class="header-inner">
        <a class="brand" href="${pagePath(code)}" aria-label="WireMagic · ${e(c.home)}">
          <span class="brand-icon" aria-hidden="true"><img src="/assets/wiremagic-mark.svg" alt="" /></span>
          <span class="brand-word">WireMagic</span>
        </a>
        <nav class="site-nav" id="site-nav" aria-label="${e(c.navigation)}" data-site-nav>
          ${nav.join('\n          ')}
        </nav>
        <div class="header-actions">
          ${languageMenu(code, route)}
          ${link(pagePath(code, 'download'), c.download, ` class="button button-primary button-small header-cta"${route === 'download' ? ' aria-current="page"' : ''}`)}
          <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav" aria-label="${e(c.menu)}" data-nav-toggle><span></span><span></span><span></span></button>
        </div>
      </div>
    </header>`;
}

export function localizedFooter(code) {
  const c = copy[code].common;
  const en = (path, text) => englishLink(path, `${text} (${c.english})`);
  const list = items => `<ul class="footer-links">${items.map(item => `<li>${item}</li>`).join('')}</ul>`;
  return `<footer class="site-footer">
      <div class="container footer-grid">
        <div><h2 class="footer-title">WireMagic</h2><p>${e(tagline(code))}</p></div>
        <div><h3 class="footer-title">${e(c.product)}</h3>${list([link(pagePath(code, 'download'), c.download), link(pagePath(code, 'pricing'), c.pricing), link(pagePath(code, 'help'), c.help), en('changelog', c.changelog), link(`/account/?lang=${code}`, c.account)])}</div>
        <div><h3 class="footer-title">${e(c.resources)}</h3>${list([en('gallery', c.gallery), link(pagePath(code, 'ai-wireframe-tool'), c.ai), en('balsamiq-desktop-replacement', c.alternative), link(pagePath(code, 'bmpr-import'), c.bmpr)])}</div>
        <div><h3 class="footer-title">${e(c.company)}</h3>${list([link(pagePath(code, 'about'), c.about), en('contact', c.contact), en('privacy', c.privacy), en('terms', c.terms), en('refund', c.refund)])}</div>
      </div>
      <div class="container footer-bottom"><p>© 2026 Yibi AI LLC. ${e(c.rights)}</p>${socialLinks(c)}</div>
    </footer>`;
}

export function downloadCta(code, className = 'button button-primary') {
  const c = copy[code].common;
  const href = pagePath(code, 'download');
  return link(href, c.free, ` class="${className}" data-purchase-cta data-purchase-href="${href}" data-purchase-label="${e(c.free)}" data-early-access-href="${href}" data-early-access-label="${e(c.free)}"`);
}
// The English download page remains the release source. Fail rather than ship
// a different installer version or a partially parsed download catalogue.
export function readDownloads(html) {
  const cards = [...html.matchAll(/<article class="download-card"[\s\S]*?<\/article>/g)];
  const downloads = cards.map(([card]) => ({
    platform: card.match(/data-download-platform="([^"]+)"/)?.[1],
    arch: card.match(/data-download-architecture="([^"]+)"/)?.[1],
    href: card.match(/href="(https:\/\/updates\.wiremagic\.app\/[^\"]+)"/)?.[1],
    version: card.match(/Version ([\d.]+) ·/)?.[1],
    size: card.match(/<span class="download-package">([^<]+)<\/span>/)?.[1],
  }));
  if (downloads.length !== 3 || downloads.some(d => Object.values(d).some(v => !v)) ||
      downloads.map(d => `${d.platform}/${d.arch}`).join(',') !== 'macos/arm64,macos/x64,windows/x64' ||
      new Set(downloads.map(d => d.version)).size !== 1) {
    throw new Error('English download catalogue changed; update the localization adapter.');
  }
  return downloads;
}
function downloadPage(code, data, downloads) {
  const { common: c, download: d } = data;
  const cards = downloads.map(item => {
    const name = item.platform === 'windows' ? 'Windows · x64' : item.arch === 'arm64' ? 'macOS · Apple silicon' : 'macOS · Intel';
    const description = item.platform === 'windows' ? d.windows : item.arch === 'arm64' ? d.apple : d.intel;
    const requirement = item.platform === 'windows' ? d.winRequirement : d.macRequirement;
    return `<article class="download-card" data-download-card data-download-os="${item.platform}" data-download-arch="${item.arch}">
      <span class="download-package">${e(item.size)}</span><h2>${name}</h2><p>${e(description)}</p><p class="download-meta">${e(d.version)} ${e(item.version)} · ${e(requirement)}</p>
      <p class="download-recommendation" data-download-recommendation hidden>${e(d.recommended)}</p>
      ${link(item.href, `${c.download} · ${name}`, ` class="button button-secondary" data-download-platform="${item.platform}" data-download-architecture="${item.arch}" data-download-channel="stable"`)}
    </article>`;
  }).join('');
  const englishLink = (path, label) => link(`/${path}/`, `${label} (${c.english})`, ' hreflang="en"');
  return `<section class="section download-section"><div class="container">
    <header class="download-intro">
      <p class="section-label">${e(d.eyebrow)}</p><h1>${e(d.heading)}</h1><p class="section-copy">${e(d.intro)}</p>
      <ul class="trust-strip" aria-label="${e(d.assurancesLabel)}"><li>${e(d.trustSigned)}</li><li>${e(d.trustFree)}</li><li>${e(d.trustLocal)}</li></ul>
    </header>
    <div class="download-release"><span>${e(d.release)} · ${e(downloads[0].version)}</span>${englishLink('changelog', d.whatsNew)}</div>
    <div class="download-grid">${cards}</div>
    <aside class="download-upgrade"><strong>${e(d.upgradeTitle)}</strong><p>${e(d.upgrade)}</p></aside>
    <section class="download-start" aria-labelledby="start-heading">
      <div><p class="section-label">${e(d.afterDownload)}</p><h2 id="start-heading">${e(d.installTitle)}</h2></div>
      <div class="download-steps">
        <article><span aria-hidden="true">01</span><div><h3>${e(d.installStepTitle)}</h3><p>${e(d.install)}</p></div></article>
        <article><span aria-hidden="true">02</span><div><h3>${e(d.startStepTitle)}</h3><p>${e(d.startStep)}</p>${link(pagePath(code, 'help'), d.guides)}</div></article>
      </div>
    </section>
    <div class="download-info-grid">
      <article class="download-info-card"><h2>${e(d.signedTitle)}</h2><p>${e(d.signed)}</p></article>
      <article class="download-info-card"><h2>${e(d.chooseTitle)}</h2><p>${e(d.choose)}</p></article>
    </div>
  </div></section>`;
}

export function renderPage(code, route, downloads) {
  const data = copy[code];
  const c = data.common;
  // The home page has its own template: scripts/site/home.mjs.
  if (route === '') throw new Error('renderPage does not render the home page.');
  const key = ({ 'ai-wireframe-tool': 'ai', 'bmpr-import': 'bmpr', about: 'about', download: 'download', pricing: 'pricing' })[route];
  const content = key === 'pricing' ? pricingCopy[code].metadata : data[key];
  const locale = LOCALES.find(l => l.code === code);
  const url = `https://wiremagic.ai${pagePath(code, route)}`;
  const graph = [
    { '@type': 'WebPage', '@id': `${url}#page`, url, name: content.title, description: content.description, inLanguage: code,
      isPartOf: { '@id': 'https://wiremagic.ai/#website' }, about: { '@id': 'https://wiremagic.ai/#software' } },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: c.home, item: `https://wiremagic.ai${pagePath(code)}` },
      ...(route ? [{ '@type': 'ListItem', position: 2, name: content.title, item: url }] : [])] },
  ];
  const body = key === 'pricing' ? renderPricing(code, c.english) : key === 'download' ? downloadPage(code, data, downloads) : renderMarketing(code, route, data, downloadCta);
  return `<!doctype html>
<!-- Generated by npm run i18n. Edit scripts/i18n/locales and templates. -->
<html lang="${code}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${e(content.title)}</title>
    <meta name="description" content="${e(content.description)}" />
    <meta name="author" content="Yibi AI LLC" />
    <link rel="canonical" href="${url}" />
    ${alternateLinks(route)}
    <link rel="icon" href="/assets/search-favicon-96.png" type="image/png" sizes="96x96" />
    <link rel="icon" href="/assets/search-favicon.svg" type="image/svg+xml" sizes="any" />
    <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" sizes="180x180" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="WireMagic" />
    <meta property="og:title" content="${e(content.title)}" />
    <meta property="og:description" content="${e(content.description)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:locale" content="${locale.og}" />
    ${LOCALES.filter(l => l.code !== code).map(l => `<meta property="og:locale:alternate" content="${l.og}" />`).join('\n    ')}
    <meta property="og:image" content="https://wiremagic.ai/assets/social-preview.png?v=20260807" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@WireMagic_AI" />
    <meta name="twitter:title" content="${e(content.title)}" />
    <meta name="twitter:description" content="${e(content.description)}" />
    <meta name="twitter:image" content="https://wiremagic.ai/assets/social-preview.png?v=20260807" />
    <link rel="stylesheet" href="/assets/styles.css?v=20261120a" />
    <link rel="stylesheet" href="/assets/brand-refresh.css?v=20261124a" />
    ${route === 'download' ? '<link rel="stylesheet" href="/assets/download.css?v=20260920a" />' : ''}
    ${route === 'ai-wireframe-tool' ? '<link rel="stylesheet" href="/assets/ai-wireframe.css?v=20260920a" />' : ''}
    ${route === 'bmpr-import' ? '<link rel="stylesheet" href="/assets/bmpr-migration.css?v=20261219" />' : ''}
    ${route === 'pricing' ? '<link rel="stylesheet" href="/assets/pricing.css?v=20261013l" />' : ''}
    <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>
  </head>
  <body class="localized-page${route === 'download' ? ' download-page' : ''}">
    <a class="skip-link" href="#main">${e(c.skip)}</a>
    ${localizedHeader(code, route)}
    <main id="main"${route === 'pricing' ? ' data-pricing-page' : ` class="locale-content${route === 'ai-wireframe-tool' ? ' ai-page' : ''}"`}>
      ${body}
    </main>
    ${localizedFooter(code)}
    <script src="/assets/site-language.js?v=20261013b"></script>
    <script src="/assets/site-config.js"></script>
    <script src="/assets/analytics.js?v=20261120a"></script>
    <script src="/assets/purchase-pricing.js"></script>
    ${route === 'pricing' ? `<script id="pricing-locale" type="application/json">${JSON.stringify({ locale: code, messages: pricingCopy[code].runtime }).replace(/</g, '\\u003c')}</script><script src="/assets/pricing-locale.js?v=20261013b"></script>` : ''}
    <script src="/assets/site.js?v=${route === 'bmpr-import' ? '20261219d' : '20261013m'}"></script>
  </body>
</html>
`.replace(/[ \t]+$/gm, '');
}
