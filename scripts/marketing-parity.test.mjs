import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LOCALES, ROUTES, pagePath } from './i18n/manifest.mjs';

const read = (code, route) => readFileSync(new URL(`..${pagePath(code, route)}index.html`, import.meta.url), 'utf8');
const main = html => html.match(/<main\b[\s\S]*?<\/main>/)[0];
const classCount = (html, name) => [...html.matchAll(/class="([^"]+)"/g)].filter(m => m[1].split(/\s+/).includes(name)).length;
const refs = (html, attr, route) => [...html.matchAll(new RegExp(`\\b${attr}="([^"]+)"`, 'g'))].map(m => {
  const url = new URL(m[1].replaceAll('&amp;', '&'), `https://wiremagic.ai/${route ? route+'/' : ''}`);
  url.pathname = url.pathname.replace(/^\/(zh-CN|zh-TW|ja|de|fr|es|pt-BR)(?=\/)/, '');
  // The home page's product sketch and the page built from it exist once per language, so each
  // page carries its own files where English carries the English ones (home.test.mjs checks them).
  url.pathname = url.pathname.replace(/\/weekend-hikes\.[A-Za-z-]+\.(png|jpg)$/, '/weekend-hikes.<language>.$1');
  return url.origin + url.pathname + url.hash;
});
const sections = {
  '': ['hm-hero', 'hm-lantern', 'hm-sketch', 'hm-sheet', 'hm-both', 'hm-card', 'hm-why', 'hm-steps', 'hm-step', 'hm-gallery', 'hm-shot', 'hm-facts', 'hm-plans', 'hm-plan', 'hm-close'],
  'ai-wireframe-tool': ['ai-intro', 'ai-opening', 'ai-demo', 'feature-grid', 'feature-card', 'feature-icon', 'compare-table', 'faq-grid', 'cta-panel'],
  'bmpr-import': ['bmpr-hero', 'migration-jump-links', 'bmpr-steps', 'migration-case', 'migration-demo', 'migration-comparison', 'migration-view', 'migration-result', 'migration-downloads', 'bmpr-faq'],
  'about': ['page-hero', 'page-hero-inner', 'content', 'prose'],
  'download': ['download-intro', 'download-card', 'trust-strip', 'download-start', 'download-info-card'],
  'pricing': ['intro-note', 'pro-row', 'plan-tier', 'compare-table', 'faq-grid', 'cta-panel'],
};

test('all localized marketing routes retain English modules, headings, media, links and CTA hooks', () => {
  for (const route of ROUTES) {
    const english = main(read('en', route));
    for (const { code } of LOCALES.filter(l => l.code !== 'en')) {
      const html = main(read(code, route));
      for (const name of sections[route]) assert.equal(classCount(html,name),classCount(english,name),`${code}/${route}: ${name}`);
      for (const tag of ['h1','h2','h3','video','track','time']) assert.equal((html.match(new RegExp(`<${tag}\\b`,'g'))??[]).length,(english.match(new RegExp(`<${tag}\\b`,'g'))??[]).length,`${code}/${route}: ${tag}`);
      if (route === 'about') assert.match(html, /<p><strong>[^<]+<\/strong>/, `${code}: emphasized brand belief`);
      if (route === 'bmpr-import') {
        assert.match(html, /<time datetime="2026-12-19">[^<]+<\/time>/);
        const images = [...html.matchAll(/<a class="migration-image"[^>]+>/g)];
        assert.equal(images.length, 9);
        for (const [tag] of images) assert.match(tag, /aria-label="[^"]+"/);
      }
      for (const attr of ['href','src','poster']) {
        const actual = new Set(refs(html,attr,route));
        for (const target of refs(english,attr,route)) assert.ok(actual.has(target),`${code}/${route}: missing ${attr} ${target}`);
      }
      assert.equal((html.match(/data-purchase-cta\b/g)??[]).length,(english.match(/data-purchase-cta\b/g)??[]).length,`${code}/${route}: CTA tracking`);
      const css = h => [...h.matchAll(/href="[^\"]*\/assets\/([^\"]+\.css)\?/g)].map(m=>m[1]).sort();
      assert.deepEqual(css(read(code,route)),css(read('en',route)),`${code}/${route}: stylesheet set`);
    }
  }
});

test('AI landing metadata and FAQ answers reflect the visible English page', () => {
  const html = read('en', 'ai-wireframe-tool');
  const graph = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .flatMap(match => JSON.parse(match[1])['@graph']);
  const page = graph.find(node => node['@type'] === 'WebPage');
  const faq = graph.find(node => node['@type'] === 'FAQPage');
  const text = value => value.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  assert.equal(html.match(/<title>([^<]*)<\/title>/)[1], page.name);
  const metadata = new Map([...html.matchAll(/<meta\s+(?:name|property)="([^"]+)"\s+content="([^"]+)"/g)]
    .map(([, key, value]) => [key, value]));
  for (const key of ['og:title', 'twitter:title']) assert.equal(metadata.get(key), page.name, key);
  for (const key of ['description', 'og:description', 'twitter:description']) {
    assert.equal(metadata.get(key), page.description, key);
  }
  const questions = main(html).match(/<div class="faq-grid">([\s\S]*?)<\/div>/)[1];
  const visible = [...questions.matchAll(/<h3>(.*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)]
    .map(([, question, answer]) => [text(question), text(answer)]);
  assert.ok(visible.length > 0);
  assert.deepEqual(visible, faq.mainEntity.map(item => [item.name, item.acceptedAnswer.text]));
});

test('localized footer retains English destinations and social links', () => {
  const english=read('en','').match(/<footer\b[\s\S]*?<\/footer>/)[0];
  for(const {code} of LOCALES.filter(l=>l.code!=='en')) for(const route of ROUTES) {
    const html=read(code,route).match(/<footer\b[\s\S]*?<\/footer>/)[0];
    const actual=new Set(refs(html,'href',route));
    for(const target of refs(english,'href','')) assert.ok(actual.has(target),`${code}/${route}: footer missing ${target}`);
    assert.equal(classCount(html,'footer-social'),2);
  }
});

test('the current migration demo separates original, untouched and adjusted exports', () => {
  for (const {code} of LOCALES) {
    const html = main(read(code, 'bmpr-import'));
    assert.doesNotMatch(html, /1\.0\.2|[{}]/);
    assert.match(html, /WireMagic 1\.3\.0/);
    assert.match(html, /<h1>[^\n]*<em>[^<]+<\/em>[^\n]*<\/h1>/);
    assert.equal((html.match(/<h1>/g) ?? []).length, 1);
    assert.match(html, /id="migration-demo-caption">28/);
    assert.equal((html.match(/class="migration-comparison page-/g) ?? []).length, 3);
    for (const id of ['how-it-works', 'example', 'example-files', 'import-report', 'faq']) {
      assert.equal(html.split('id="' + id + '"').length, 2, code + ' ' + id);
    }
    for (const name of ['team','profile','notifications']) {
      for (const state of ['balsamiq','wiremagic','edited']) {
        const basename = state + '-' + name + '.png';
        const version = state === 'balsamiq' ? '' : '?v=20261219';
        assert.ok(html.includes('href="/assets/bmpr-migration/' + basename + version + '"'), basename);
        assert.ok(html.includes('for="' + name + '-' + state + '"'), basename);
      }
      assert.ok(html.includes('id="' + name + '-edited" class="migration-choice" type="radio" name="stage-' + name + '" checked'));
    }
    assert.equal((html.match(/ download>/g) ?? []).length, 4, code);
    assert.equal((html.match(/<video /g) ?? []).length, 1, code);
    assert.ok(html.includes('href="' + pagePath(code,'download') + '"'), code);
  }
});

test('both BMPR entry points use the current edit sequence and stylesheet', () => {
  for (const html of [read('en','balsamiq-desktop-replacement'), ...LOCALES.map(({code})=>read(code,'bmpr-import'))]) {
    for (const name of ['bmpr-migration.css','bmpr-migration/migration-demo.mp4','bmpr-migration/migration-demo.en.vtt','bmpr-migration/poster.png']) {
      assert.ok(html.includes('assets/' + name + '?v=20261219"'), name);
    }
  }
});
