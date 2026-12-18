/**
 * @file home — Render the home page of every language from one template and per-language copy.
 * @module website/scripts/site
 *
 * The English home page is generated like the others, so the eight versions cannot drift apart.
 * Copy lives in `home-copy/<language>.json`; a span in curly braces is the emphasised part of a
 * heading. The gallery cards come from the gallery's own content. The first screen and the closing
 * one are painted in the browser by `assets/home-scene.js`; this template only places the canvases
 * and the text that sits over them.
 *
 *   node scripts/site/home.mjs --hand-chars   prints every character the page sets in the hand font
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { homeCopy } from './home-copy.mjs';
export { homeCopy };
import { LOCALES, pagePath } from '../i18n/manifest.mjs';
import { alternateLinks, copy as siteCopy, localizedFooter, localizedHeader } from '../i18n/render.mjs';
import { buildFooter } from '../sync-footers.mjs';
import { buildHeader } from '../sync-headers.mjs';
import { readPieces } from './gallery.mjs';
import { ROOT, escapeHtml as e } from './page.mjs';

const SITE = 'https://wiremagic.ai';
const VERSIONS = { styles: '20261120a', brand: '20261219b', home: '20261219d', analytics: '20261120a', site: '20261013m', language: '20261013b' };
/** The piece whose replay plays where the page says an agent draws for you. */
const REPLAY_PIECE = 'redis';

// The two Chinese paintings carry a vertical inscription next to the seal.
const INSCRIPTIONS = {'zh-CN': ['逸笔草草', '不求形似'], 'zh-TW': ['逸筆草草', '不求形似']};

/** Languages without an italic and without glyphs in the serif: their headings are set in the hand font. */
const HAND_HEADINGS = ['zh-CN', 'zh-TW', 'ja'];
/** Everything one language's page sets in the hand font, which is cut down to exactly these characters. */
export function handText(code, t) {
  const set = [(INSCRIPTIONS[code] ?? []).join(''), t.plans.signature.sample, '0123456789$%,.'];
  if (HAND_HEADINGS.includes(code)) {
    set.push(t.plans.signature.big);
    const walk = (value, key) => {
      if (typeof value === 'string') { if (key === 'heading') set.push(value.replace(/[{}]/g, '')); }
      else Object.entries(value).forEach(([name, child]) => walk(child, Array.isArray(value) ? key : name));
    };
    walk(t, '');
  }
  return set.join('');
}
let handChars;
/**
 * Fail when the copy needs a character the cut-down hand font does not hold; a missing one would
 * show in a fallback font in the middle of a heading.
 */
export function checkHandFont(code, t) {
  handChars ??= new Set(readFileSync(new URL('./hand-font-chars.txt', import.meta.url), 'utf8').replace(/\n$/, ''));
  const missing = [...new Set(handText(code, t))].filter((char) => !handChars.has(char));
  if (missing.length) {
    throw new Error(
      `home-copy/${code}.json sets "${missing.join('')}" in the hand font, which does not hold it. Run scripts/site/subset-hand-font.py.`
    );
  }
}

/** `Plain text {emphasised part} more text` as HTML, everything escaped. */
function emphasised(text) {
  return e(text).replace(/\{([^{}]+)\}/g, '<em>$1</em>');
}

/** The lede's sentences, one to a line where the screen is wide enough for that. */
function ledeLines(lines) {
  // A full-width full stop already carries the space that follows it.
  return lines.map((line, i) => `<span>${e(line)}</span>${i < lines.length - 1 && !line.endsWith('。') ? ' ' : ''}`).join('');
}

const DOWNLOAD_ICON =
  '<svg class="hm-os" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v8.2l2.6-2.6 1 1L8 11.2 4.4 7.6l1-1L8 9.2zM2.5 12.5h11V14h-11z" /></svg>';

/** The line a section opens with: drawn as the page scrolls to it. */
const RULES = [
  'M2 20c80-16 150 14 240 2s150-18 250-4 170 16 260 0 190-12 326 2',
  'M2 14c110 14 190-10 300-4s170 18 280 8 210-16 300-6 130 10 196 4'
];
let ruleIndex = 0;
const rule = () =>
  `<svg class="hm-rule" viewBox="0 0 1080 34" preserveAspectRatio="none" aria-hidden="true"><path data-home-rule pathLength="1" stroke-dasharray="1 2" d="${RULES[ruleIndex++ % RULES.length]}" /></svg>`;

/**
 * The product sketch of the Sketch section. It is an export from the app, not an illustration: the
 * same drawing made with the app's own controls once per language, so each page shows its own.
 */
const SKETCH = { width: 2061, height: 1503, file: (code) => `assets/home/sketch/weekend-hikes.${code}.png` };

/**
 * The sketch, what the agent reads from it, and the page it built: all three are real. The sketch is
 * the Sketch section's export, the strip names the controls `get_context_state` returned for it, and
 * the page is a screenshot of the working page an agent wrote from that reading, in the same language.
 */
const BUILT = { width: 1080, height: 684, file: (code) => `assets/home/built/weekend-hikes.${code}.jpg` };
const artBuilt = (code, root) => `<div class="hm-built hm-draw" data-home-draw style="--real: 2s" aria-hidden="true">
                  <img class="hm-built-sketch fl" src="${root}${SKETCH.file(code)}" width="${SKETCH.width}" height="${SKETCH.height}" alt="" loading="lazy" decoding="async" />
                  <div class="hm-built-read rm"><b>› get_context_state</b><span>title · searchBox · button<br />map · lineChart · stickyNote</span></div>
                  <svg class="hm-built-arrow" viewBox="0 0 60 40"><path class="dr" pathLength="1" d="M4 24c14-11 30-11 46-1M39 12l12 11-16 5" /></svg>
                  <img class="hm-built-page rl" src="${root}${BUILT.file(code)}" width="${BUILT.width}" height="${BUILT.height}" alt="" loading="lazy" decoding="async" />
                </div>`;

const FACT_ICONS = [
  '<svg viewBox="0 0 34 34" aria-hidden="true"><path d="M5 9.5C5 8 6 7 7.5 7h6l3 3.5h10c1.5 0 2.5 1 2.5 2.5v12c0 1.5-1 2.5-2.5 2.5h-19C6 27.5 5 26.5 5 25z" /><path d="M11 19.5h12" /></svg>',
  '<svg viewBox="0 0 34 34" aria-hidden="true"><rect x="5" y="8" width="24" height="15" rx="2.5" /><path d="M12 28h10M17 23v5M11.5 15.5h3M19.5 15.5h3" /></svg>',
  '<svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="11" /><path d="M9.5 24.5l15-15" /></svg>'
];

function structuredData(code, t, url) {
  const graph =
    code === 'en'
      ? [
          {
            '@type': 'Organization',
            '@id': `${SITE}/#organization`,
            name: 'Yibi AI LLC',
            url: `${SITE}/`,
            email: 'support@wiremagic.ai',
            logo: { '@type': 'ImageObject', url: `${SITE}/assets/app-icon-512.png`, width: 512, height: 512 }
          },
          {
            '@type': 'WebSite',
            '@id': `${SITE}/#website`,
            name: 'WireMagic',
            alternateName: ['逸笔', 'wiremagic.ai'],
            url: `${SITE}/`,
            inLanguage: 'en',
            publisher: { '@id': `${SITE}/#organization` }
          },
          {
            '@type': 'SoftwareApplication',
            '@id': `${SITE}/#software`,
            name: 'WireMagic',
            url: `${SITE}/`,
            applicationCategory: 'DesignApplication',
            operatingSystem: 'macOS, Windows',
            description: t.description,
            isAccessibleForFree: true,
            creator: { '@id': `${SITE}/#organization` },
            publisher: { '@id': `${SITE}/#organization` }
          },
          {
            '@type': 'BreadcrumbList',
            '@id': `${SITE}/#breadcrumb`,
            itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` }]
          }
        ]
      : [
          {
            '@type': 'WebPage',
            '@id': `${url}#page`,
            url,
            name: t.title,
            description: t.description,
            inLanguage: code,
            isPartOf: { '@id': `${SITE}/#website` },
            about: { '@id': `${SITE}/#software` }
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [{ '@type': 'ListItem', position: 1, name: siteCopy[code].common.home, item: url }]
          }
        ];
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

/** A fixed example. The checkbox changes only the drawing on this page, with no AI request. */
function expenseFlow(f) {
  return `<div class="hm-flow-demo">
            <input type="checkbox" id="finance-review" aria-controls="expense-flow-diagram" checked />
            <label for="finance-review">${e(f.review)}</label>
            <svg id="expense-flow-diagram" viewBox="0 0 540 430" role="group" aria-label="${e(f.label)}">
              <defs>
                <marker id="flow-tip" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto">
                  <path d="M1 1 7 4 1 7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                </marker>
              </defs>
              <g class="hm-flow-core">
                <rect x="36" y="7" width="216" height="52" rx="26" />
                <text x="144" y="34">${e(f.submit)}</text>
                <path d="M144 59v40" />
                <rect x="36" y="101" width="216" height="56" rx="6" />
                <text x="144" y="130">${e(f.manager)}</text>
                <path class="hm-flow-direct" d="M144 157v212" />
                <rect x="36" y="371" width="216" height="52" rx="26" fill="#def1e5" />
                <text x="144" y="398">${e(f.pay)}</text>
              </g>
              <g class="hm-flow-branch">
                <path d="M144 157v41" />
                <polygon points="144,200 273,259 144,318 15,259" fill="#fff0cd" />
                <text x="144" y="260">${e(f.threshold)}</text>
                <path d="M273 259h65" />
                <text class="hm-flow-yn" x="306" y="242">${e(f.yes)}</text>
                <rect x="340" y="231" width="196" height="56" rx="6" fill="#f9e2d9" />
                <text x="438" y="260">${e(f.finance)}</text>
                <path d="M438 287v98q0 12-12 12H254" />
                <path d="M144 318v51" />
                <text class="hm-flow-yn" x="184" y="342">${e(f.no)}</text>
              </g>
            </svg>
          </div>`;
}

/** Silent, captioned clips with a localized text equivalent. Only the gallery replay auto-plays. */
function walkthrough(root, clip, poster, seconds, copy) {
  const media = `${root}assets/home/${clip}`;
  return `<details class="hm-watch" id="${clip}">
          <summary>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" stroke-width="1.5" /><path d="M10 7.75 16.5 12 10 16.25Z" fill="currentColor" /></svg>
            <span id="${clip}-label">${e(copy.title)}</span>
            <time datetime="PT${seconds}S">0:${seconds}</time>
          </summary>
          <figure>
            <video controls playsinline loading="lazy" preload="none" width="1920" height="1080" poster="${media}.${poster}" aria-labelledby="${clip}-label" aria-describedby="${clip}-text">
              <source src="${media}.mp4" type="video/mp4" />
              <a href="${media}.mp4">${e(copy.title)}</a>
            </video>
            <figcaption id="${clip}-text">
              <small>${e(copy.note)}</small>
              <p>${e(copy.transcript)}</p>
            </figcaption>
          </figure>
        </details>`;
}

/** The home page of one language, complete. */
export function renderHome(code, pieces = readPieces(ROOT)) {
  const t = homeCopy(code);
  checkHandFont(code, t);
  ruleIndex = 0;
  const english = code === 'en';
  const locale = LOCALES.find((item) => item.code === code);
  const url = `${SITE}${pagePath(code)}`;
  // English pages use relative links like the rest of the English site; the others are absolute.
  const root = english ? './' : '/';
  const page = (route) => (english ? `./${route}/` : pagePath(code, route));
  // Pages that exist in English only.
  const englishOnly = (path) => (english ? `./${path}` : `/${path}`);
  const foreign = english ? '' : ' hreflang="en"';
  const download = `<a class="hm-btn hm-primary" href="${page('download')}" data-purchase-cta data-purchase-href="${page('download')}" data-purchase-label="${e(t.hero.download)}" data-early-access-href="${page('download')}" data-early-access-label="${e(t.hero.download)}">${DOWNLOAD_ICON}<span data-purchase-cta-label>${e(t.hero.download)}</span></a>`;
  const actions = (href, label) => `<div class="hm-cta">${download}<a class="hm-btn hm-ghost" href="${href}">${e(label)} <span class="hm-arrow" aria-hidden="true">→</span></a></div>`;
  const replay = pieces.find((piece) => piece.slug === REPLAY_PIECE) ?? pieces[0];
  const list = (points, name = '') => `<ul${name ? ` class="${name}"` : ''}>${points.map((point) => `<li>${e(point)}</li>`).join('')}</ul>`;
  const head = (kicker, heading, sub) =>
    `<div class="hm-head hm-reveal">${rule()}<span class="hm-kicker">${e(kicker)}</span><h2>${emphasised(heading)}</h2>${sub ? `<p class="hm-sub">${e(sub)}</p>` : ''}</div>`;
  const verse = INSCRIPTIONS[code]?.map((line) => [...line].map((char) => `<span>${e(char)}</span>`).join('')).join('<br />');
  for (const piece of pieces) {
    if (!t.gallery.items[piece.slug]) throw new Error(`home-copy/${code}.json has no gallery line for "${piece.slug}"`);
  }
  const cards = pieces
    .map(
      (piece) => `<a class="hm-shot" href="${englishOnly(`gallery/${piece.slug}/`)}"${foreign}>
              <div class="hm-pic"><img src="${root}gallery/${piece.slug}/${piece.files.poster}" alt="" width="1920" height="1080" loading="lazy" decoding="async" /></div>
              <div class="hm-meta"><h3>${e(piece.data.project)}</h3><small>${e(t.gallery.items[piece.slug])}</small><span class="hm-go2">${e(t.gallery.watch)} <span aria-hidden="true">→</span></span></div>
            </a>`
    )
    .join('\n            ');

  return `<!doctype html>
<!-- Generated by npm run i18n from scripts/site/home.mjs and scripts/site/home-copy. -->
<html lang="${code}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${e(t.title)}</title>
    <meta name="description" content="${e(t.description)}" />
    <meta name="author" content="Yibi AI LLC" />
    <link rel="canonical" href="${url}" />
    <!-- language-alternates:start -->
    ${alternateLinks('')}
    <!-- language-alternates:end -->
    <link rel="icon" href="${root}assets/search-favicon-96.png" type="image/png" sizes="96x96" />
    <link rel="icon" href="${root}assets/search-favicon.svg" type="image/svg+xml" sizes="any" />
    <link rel="apple-touch-icon" href="${root}assets/apple-touch-icon.png" sizes="180x180" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="WireMagic" />
    <meta property="og:title" content="${e(t.title)}" />
    <meta property="og:description" content="${e(t.description)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:locale" content="${locale.og}" />
    ${LOCALES.filter((item) => item.code !== code).map((item) => `<meta property="og:locale:alternate" content="${item.og}" />`).join('\n    ')}
    <meta property="og:image" content="${SITE}/assets/social-preview.png?v=20260807" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@WireMagic_AI" />
    <meta name="twitter:title" content="${e(t.title)}" />
    <meta name="twitter:description" content="${e(t.description)}" />
    <meta name="twitter:image" content="${SITE}/assets/social-preview.png?v=20260807" />
    <link rel="preload" href="${root}assets/fonts/InterVariable.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="${root}assets/fonts/${HAND_HEADINGS.includes(code) ? 'LXGWWenKaiLite-subset' : 'InstrumentSerif-Regular'}.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="${root}assets/styles.css?v=${VERSIONS.styles}" />
    <link rel="stylesheet" href="${root}assets/brand-refresh.css?v=${VERSIONS.brand}" />
    <link rel="stylesheet" href="${root}assets/home.css?v=${VERSIONS.home}" />
    <script type="application/ld+json">${structuredData(code, t, url)}</script>
  </head>
  <body class="home2-page${english ? '' : ' localized-page'}">
    <a class="skip-link" href="#main">${e(siteCopy[code].common.skip)}</a>
    ${english ? buildHeader('') : localizedHeader(code, '')}

    <main id="main" class="home2">
      <div class="hm-scene hm-hero" data-scene="hero">
        <canvas class="hm-paint" data-scene-paint aria-hidden="true"></canvas>
        ${verse ? `<div class="hm-colophon" aria-hidden="true">
          <div class="hm-verse" data-scene-verse lang="${code}">${verse}</div>
          <img data-scene-seal src="${root}assets/home/seal.png" alt="" width="216" height="116" />
        </div>` : ''}
        <div class="hm-lantern hm-win" data-scene-card="win" aria-hidden="true">
          <div class="hm-chrome"><i></i><i></i><i></i></div>
          <div class="hm-body">
            <div class="hm-row">${e(t.hero.cards.revenue)} <span>+18%</span></div>
            <svg viewBox="0 0 222 62" preserveAspectRatio="none"><defs><linearGradient id="hm-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4353cf" stop-opacity="0.42" /><stop offset="1" stop-color="#4353cf" stop-opacity="0" /></linearGradient></defs><path d="M0 52C14 40 22 24 34 26s18 16 28 12S78 2 92 6s16 30 28 30 22-24 36-28 22 14 32 12 22-12 34-10V62H0z" fill="url(#hm-area)" /><path d="M0 52C14 40 22 24 34 26s18 16 28 12S78 2 92 6s16 30 28 30 22-24 36-28 22 14 32 12 22-12 34-10" fill="none" stroke="#4353cf" stroke-width="2" stroke-linecap="round" /></svg>
            <div class="hm-pills"><span></span><span></span><span></span></div>
          </div>
        </div>
        <div class="hm-lantern hm-phone" data-scene-card="phone" aria-hidden="true">
          <div class="hm-notch"></div>
          <div class="hm-shotpic"><i></i><svg viewBox="0 0 140 70" preserveAspectRatio="none"><path d="M0 70V44c12-10 20-22 30-20s14 16 24 14 16-26 28-24 14 20 26 20 18-12 32-8v44z" fill="#3b3550" opacity="0.5" /><path d="M0 70V56c14-6 24-16 38-12s20 10 34 6 26-16 40-10 16 8 28 6v24z" fill="#262234" opacity="0.82" /></svg></div>
          <div class="hm-info"><b>${e(t.hero.cards.hike)}</b><small>${e(t.hero.cards.hikeMeta)}</small><div class="hm-track"><u></u></div></div>
          <div class="hm-go">${e(t.hero.cards.start)}</div>
        </div>
        <div class="hm-copy">
          <h1>${emphasised(t.hero.heading)}</h1>
          <p class="hm-lede">${ledeLines(t.hero.lede)}</p>
          ${actions('#flowcharts', t.flow.example)}
        </div>
        <canvas class="hm-brushes" data-scene-brushes aria-hidden="true"></canvas>
      </div>

      <section class="hm-sec hm-flow" id="flowcharts" aria-labelledby="flow-heading">
        <div class="hm-wrap hm-two">
          <div class="hm-reveal">
            ${rule()}<span class="hm-kicker">${e(t.flow.kicker)}</span>
            <h2 id="flow-heading">${emphasised(t.flow.heading)}</h2>
            <p class="hm-sub">${e(t.flow.body)}</p>
            ${download}
            <a class="hm-project" download href="${root}assets/home/expense-flow.wiremagic">${e(t.flow.project)} <span aria-hidden="true">↓</span></a>
          </div>
          ${expenseFlow(t.flow)}
        </div>
        <div class="hm-wrap">
          ${walkthrough(root, 'expense-flow', 'png', 19, t.flow.replay)}
        </div>
      </section>

      <section class="hm-sec hm-sketch" id="wireframes">
        <div class="hm-wrap hm-two">
          <div class="hm-reveal">
            ${rule()}<span class="hm-kicker">${e(t.sketch.kicker)}</span>
            <h2>${emphasised(t.sketch.heading)}</h2>
            <p class="hm-sub">${e(t.sketch.body)}</p>
            ${list(t.sketch.points, 'hm-points')}
            <p class="hm-note hm-explore">
              <a href="${page('ai-wireframe-tool')}">${e(siteCopy[code].marketing.exploreAi)} <span aria-hidden="true">→</span></a>
              <a href="${page('bmpr-import')}">${e(siteCopy[code].common.bmpr)} <span aria-hidden="true">→</span></a>
            </p>
          </div>
          <a class="hm-sheet hm-reveal" href="${root}${SKETCH.file(code)}">
            <img src="${root}${SKETCH.file(code)}" width="${SKETCH.width}" height="${SKETCH.height}" alt="${e(t.sketch.alt)}" loading="lazy" decoding="async" />
          </a>
        </div>
      </section>

      <section class="hm-sec hm-both" id="agents">
        <div class="hm-wrap">
          ${head(t.both.kicker, t.both.heading, t.both.sub)}
          <div class="hm-cards">
            <article class="hm-card hm-reveal">
              <div class="hm-body">
                <span class="hm-tag"><b>01</b> ${e(t.both.you.tag)}</span>
                <h3>${e(t.both.you.title)}</h3>
                <p>${e(t.both.you.body)}</p>
                ${list(t.both.you.points)}
              </div>
              <div class="hm-art">
                ${artBuilt(code, root)}
              </div>
            </article>
            <article class="hm-card hm-reveal">
              <div class="hm-body">
                <span class="hm-tag"><b>02</b> ${e(t.both.agent.tag)}</span>
                <h3>${e(t.both.agent.title)}</h3>
                <p>${e(t.both.agent.body)}</p>
                ${list(t.both.agent.points)}
              </div>
              <div class="hm-art">
                <div class="hm-film"><video muted loop playsinline preload="none" poster="${root}gallery/${replay.slug}/${replay.files.poster}" width="1920" height="1080" aria-label="${e(t.both.agent.videoLabel)}" data-home-replay><source src="${root}gallery/${replay.slug}/${replay.files.replay}" type="video/mp4" /></video></div>
                <p class="hm-note">${e(t.both.agent.videoNote)} <a href="${englishOnly(`gallery/${replay.slug}/`)}#evidence"${foreign}>${e(t.both.agent.videoLink)} <span aria-hidden="true">→</span></a></p>
              </div>
            </article>
          </div>
          ${walkthrough(root, 'edit-with-codex', 'jpg', 39, t.both.you.replay)}
        </div>
      </section>

      <section class="hm-night hm-why-band">
        <div class="hm-wrap">
          ${head(t.why.kicker, t.why.heading, t.why.sub)}
          <div class="hm-why hm-reveal">
            ${t.why.items.map(([title, body], index) => `<div><b>${index + 1}</b><h3>${e(title)}</h3><p>${e(body)}</p></div>`).join('\n            ')}
          </div>
        </div>
      </section>

      <section class="hm-sec hm-steps-band">
        <div class="hm-wrap">
          ${head(t.steps.kicker, t.steps.heading)}
          <div class="hm-steps hm-reveal">
            ${t.steps.items
              .map(
                ([title, body], index) =>
                  `<div class="hm-step"><b>${index + 1}</b><h3>${e(title)}</h3><p>${e(body)}</p>${
                    index === 2
                      ? `<div class="hm-say"><div><span aria-hidden="true">›</span> <span data-home-say>${e(t.steps.say)}</span></div><button type="button" data-home-copy data-copied="${e(t.steps.copied)}">${e(t.steps.copy)}</button></div>`
                      : ''
                  }</div>`
              )
              .join('\n            ')}
          </div>
        </div>
      </section>

      <section class="hm-sec hm-gallery-band" id="gallery">
        <div class="hm-wrap">
          ${head(t.gallery.kicker, t.gallery.heading, t.gallery.sub)}
          <div class="hm-gallery hm-reveal">
            ${cards}
          </div>
          <p class="hm-more hm-reveal"><a href="${englishOnly('gallery/')}"${foreign}>${e(t.gallery.all)} <span aria-hidden="true">→</span></a></p>
        </div>
      </section>

      <section class="hm-local">
        <div class="hm-wrap">
          ${head(t.local.kicker, t.local.heading)}
          <div class="hm-facts hm-reveal">
            ${t.local.items.map(([title, body], index) => `<div>${FACT_ICONS[index]}<h3>${e(title)}</h3><p>${e(body)}</p></div>`).join('\n            ')}
          </div>
        </div>
      </section>

      <section class="hm-sec hm-plans-band" id="pricing">
        <div class="hm-wrap">
          ${head(t.plans.kicker, t.plans.heading)}
          <div class="hm-plans hm-reveal">
            <div class="hm-plan hm-free">
              <h3>${e(t.plans.free.name)}</h3>
              <div class="hm-price">${e(t.plans.free.price)}<small>${e(t.plans.free.note)}</small></div>
              <p>${e(t.plans.free.body)}</p>
              ${list(t.plans.free.points)}
            </div>
            <div class="hm-plan">
              <h3>${e(t.plans.paid.name)}</h3>
              <div class="hm-price">${e(t.plans.paid.price)}<small>${e(t.plans.paid.note)}</small></div>
              <p>${e(t.plans.paid.body)}</p>
              ${list(t.plans.paid.points)}
            </div>
            <div class="hm-plan">
              <h3>${e(t.plans.signature.name)} <a class="hm-signature-price" href="${page('pricing')}#signature">$49</a></h3>
              <div class="hm-big">${e(t.plans.signature.big)}</div>
              <p>${e(t.plans.signature.body)}</p>
              <div class="hm-sigline" aria-hidden="true">${e(t.plans.signature.sample)}${verse ? ` <img src="${root}assets/home/seal-yours.png" alt="" width="92" height="50" />` : ''}</div>
            </div>
          </div>
          <p class="hm-more hm-reveal"><a href="${page('pricing')}">${e(t.plans.link)} <span aria-hidden="true">→</span></a></p>
        </div>
      </section>

      <section class="hm-scene hm-close" data-scene="close">
        <canvas class="hm-paint" data-scene-paint aria-hidden="true"></canvas>
        <div class="hm-copy hm-reveal">
          <h2>${emphasised(t.close.heading)}</h2>
          ${actions(page('help/agent-bridge'), t.hero.connect)}
        </div>
        <canvas class="hm-brushes" data-scene-brushes aria-hidden="true"></canvas>
      </section>
    </main>

    ${english ? buildFooter('./') : localizedFooter(code)}
    <script src="/assets/site-language.js?v=${VERSIONS.language}"></script>
    <script src="${root}assets/site-config.js"></script>
    <script src="${root}assets/analytics.js?v=${VERSIONS.analytics}"></script>
    <script src="${root}assets/purchase-pricing.js"></script>
    <script src="${root}assets/site.js?v=${VERSIONS.site}"></script>
    <script src="${root}assets/home.js?v=${VERSIONS.home}"></script>
    <script src="${root}assets/home-scene.js?v=${VERSIONS.home}"></script>
  </body>
</html>
`.replace(/[ \t]+$/gm, '');
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--hand-chars')) {
  process.stdout.write([...new Set(LOCALES.map(({ code }) => handText(code, homeCopy(code))).join(''))].sort().join(''));
}
