import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { LOCALES, ROUTES, TRANSLATED_ROUTES, LOCALIZED_PATHS, pagePath } from './i18n/manifest.mjs';
import { readDownloads, languageMenu, renderPage, copy } from './i18n/render.mjs';
import { PUBLIC_SITE_PATHS } from './assert-public-site-tree.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(resolve(root, path), 'utf8');
const htmlFor = (code, route) => read(`${pagePath(code, route).slice(1)}index.html`);
const targets = html => [...html.matchAll(/\bhref="([^"]+)"/g)].map(m => m[1]);
const downloads = readDownloads(read('download/index.html'));

test('all translations have self canonicals and the same reciprocal alternate cluster', () => {
  for (const route of TRANSLATED_ROUTES) {
    for (const { code } of LOCALES) {
      const html = htmlFor(code, route);
      const expected = 'https://wiremagic.ai' + pagePath(code, route);
      assert.match(html, new RegExp(`<html lang="${code}">`));
      assert.equal(html.match(/<link\s+rel="canonical"\s+href="([^"]+)"\s*\/?>/)?.[1], expected);
      const alternates = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)];
      assert.equal(alternates.length, LOCALES.length + 1);
      for (const locale of LOCALES) assert.ok(alternates.some(m => m[1] === locale.code && m[2] === 'https://wiremagic.ai' + pagePath(locale.code, route)));
      assert.ok(alternates.some(m => m[1] === 'x-default' && m[2] === 'https://wiremagic.ai' + pagePath('en', route)));
      assert.doesNotMatch(html, /content="[^"]*noindex/);
    }
  }
});

test('localized bodies, social metadata and structured data are complete without JavaScript', () => {
  for (const { code } of LOCALES.filter(l => l.code !== 'en')) {
    for (const route of ROUTES) {
      const html = htmlFor(code, route);
      assert.equal([...html.matchAll(/<h1\b/g)].length, 1);
      assert.match(html, /<title>[^<]+<\/title>/);
      assert.match(html, /<meta name="description" content="[^"]+"/);
      assert.match(html, /<meta property="og:locale"/);
      assert.match(html, /<meta name="twitter:title"/);
      const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
      const page = graph.find(n => n['@type'] === 'WebPage');
      assert.equal(page.inLanguage, code);
      assert.equal(page.url, 'https://wiremagic.ai' + pagePath(code, route));
      assert.ok(!graph.some(n => ['FAQPage', 'AggregateRating', 'Review'].includes(n['@type'])));
      if (route !== 'download') {
        const main = html.match(/<main\b[\s\S]*?<\/main>/)[0];
        assert.ok(main.includes(`href="${pagePath(code, 'download')}"`));
      }
      assert.doesNotMatch(html, /undefined|\[object Object\]|navigator\.language|http-equiv="refresh"/);
    }
  }
});

test('every localized link, asset and local fragment resolves to a published target', () => {
  for (const file of LOCALIZED_PATHS) {
    assert.ok(PUBLIC_SITE_PATHS.includes(file));
    const html = read(file);
    const refs = [...html.matchAll(/\b(?:href|src|poster)="([^"]+)"/g)].map(m => m[1]);
    for (const ref of refs) {
      if (/^(https?:|mailto:)/.test(ref)) continue;
      const url = new URL(ref, `https://wiremagic.ai/${file}`);
      const local = url.pathname.slice(1) + (url.pathname.endsWith('/') ? 'index.html' : '');
      assert.ok(existsSync(resolve(root, local)), `${file}: missing ${ref}`);
      assert.ok(PUBLIC_SITE_PATHS.includes(local), `${file}: unpublished ${ref}`);
      if (url.hash) assert.ok(read(local).includes(`id="${url.hash.slice(1)}"`), `${file}: missing fragment ${ref}`);
    }
  }
});

test('language switch keeps translated topics and explicitly identifies home fallback', () => {
  for (const { code } of LOCALES) {
    for (const route of TRANSLATED_ROUTES) {
      const menu = languageMenu(code, route);
      assert.deepEqual(targets(menu), LOCALES.map(l => pagePath(l.code, route)));
      assert.equal((menu.match(/aria-current="page"/g) ?? []).length, 1);
    }
  }
  const fallback = languageMenu('en', 'privacy');
  assert.ok(fallback.includes(copy.en.common.languageHomes));
  assert.deepEqual(targets(fallback), LOCALES.map(l => pagePath(l.code)));
  assert.doesNotMatch(fallback, /aria-current/);
  for (const route of ['account', 'purchase', 'billing/success', 'billing/cancel', 'privacy', 'terms', 'refund']) {
    assert.doesNotMatch(read(`${route}/index.html`), /rel="alternate" hreflang=/, 'do not invent translations');
  }
});

test('all installer targets and architecture hooks match the English release source', () => {
  for (const { code } of LOCALES.filter(l => l.code !== 'en')) {
    const html = htmlFor(code, 'download');
    const hrefs = targets(html).filter(h => h.startsWith('https://updates.wiremagic.app/'));
    assert.deepEqual(hrefs, downloads.map(d => d.href));
    for (const d of downloads) {
      assert.ok(html.includes(`data-download-platform="${d.platform}" data-download-architecture="${d.arch}" data-download-channel="stable"`));
      assert.ok(html.includes(d.version));
      assert.ok(html.includes(d.size));
    }
    assert.ok(html.includes('1.0 / 1.0.1'));
    assert.ok(html.includes(copy[code].download.upgrade));
  }
});

test('release adapter refuses partial catalogues and propagates a release change', () => {
  const english = read('download/index.html');
  assert.throws(() => readDownloads(english.replace('data-download-platform="windows"', 'data-platform="windows"')));
  // Simulate the next release from whatever version the page carries now, so the test does not
  // go vacuous after each release (it pinned 1.0.4 -> 1.0.5 and passed trivially from 1.0.5 on).
  const current = english.match(/Stable release · (\d+\.\d+\.\d+)/u)[1];
  const next = readDownloads(english.replaceAll(current, '9.9.9'));
  const japanese = renderPage('ja', 'download', next);
  assert.ok(japanese.includes('WireMagic-9.9.9-mac-arm64.dmg'));
  assert.ok(!japanese.includes(current), `ja still shows ${current}`);
});

test('every download page preserves the English guidance and layout sections', () => {
  for (const { code } of LOCALES) {
    const html = htmlFor(code, 'download');
    const main = html.match(/<main\b[\s\S]*?<\/main>/)[0];
    for (const section of ['download-section', 'download-intro', 'trust-strip', 'download-release', 'download-start', 'download-steps', 'download-info-grid']) {
      assert.ok(main.includes(section), `${code}: missing ${section}`);
    }
    assert.equal((main.match(/class="download-info-card"/g) ?? []).length, 2);
    const assurances = main.match(/<ul class="trust-strip"[\s\S]*?<\/ul>/)[0];
    assert.equal((assurances.match(/<li>/g) ?? []).length, 3);
    const steps = main.match(/<div class="download-steps">([\s\S]*?)<\/section>/)[1];
    assert.equal((steps.match(/<article>/g) ?? []).length, 2);
    const paths = targets(main).map(h => new URL(h, 'https://wiremagic.ai' + pagePath(code, 'download')).pathname);
    assert.ok(paths.includes(pagePath(code, 'help')), `${code}: missing getting-started guide`);
    assert.ok(paths.includes('/changelog/'), `${code}: missing release notes`);
    assert.doesNotMatch(main, /locale-intro|home-chapter/);
  }
});

test('English-only destinations are disclosed on localized pages', () => {
  for (const { code } of LOCALES.filter(l => l.code !== 'en')) {
    for (const route of ROUTES) {
      const html = htmlFor(code, route);
      for (const destination of ['privacy', 'terms', 'refund', 'changelog']) {
        assert.ok(html.includes(`href="/${destination}/" hreflang="en"`));
      }
    }
  }
});

// Resolve relative English links and root-relative translations before comparing.
test('primary navigation keeps English destinations and order in every language', () => {
  const sections = ['', 'gallery', 'pricing', 'help', 'about', 'account'];
  for (const { code } of LOCALES) {
    for (const route of ROUTES) {
      const html = htmlFor(code, route);
      const nav = html.match(/<nav class="site-nav"[\s\S]*?<\/nav>/)[0];
      const paths = targets(nav).map(href => new URL(href, 'https://wiremagic.ai' + pagePath(code, route)).pathname);
      assert.deepEqual(paths, sections.map(section => pagePath(TRANSLATED_ROUTES.includes(section) ? code : 'en', section)));
      if (code !== 'en') {
        assert.ok(nav.includes(`href="/account/?lang=${code}">${copy[code].common.account}</a>`));
        for (const section of ['help']) {
          assert.ok(nav.includes(`href="${pagePath(code, section)}">${copy[code].common[section]}</a>`));
        }
      }
    }
  }
});
