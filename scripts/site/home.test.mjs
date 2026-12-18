/**
 * @file home.test — The home page template holds for every language.
 * @module website/scripts/site
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import { LOCALES } from '../i18n/manifest.mjs';
import { checkHandFont, homeCopy, renderHome } from './home.mjs';
import { ROOT, escapeHtml } from './page.mjs';

const main = (html) => html.match(/<main\b[\s\S]*?<\/main>/)[0];

test('every language renders one headline, both calls to action and no stray markers', () => {
  for (const { code } of LOCALES) {
    const html = renderHome(code);
    const body = main(html);
    assert.match(html, new RegExp(`<html lang="${code}">`), code);
    assert.equal((body.match(/<h1\b/g) ?? []).length, 1, `${code}: one h1`);
    assert.match(body, /<h1[^>]*><em>|<h1[^>]*>[^<]+<em>[^<]+<\/em>/, `${code}: the headline has its emphasised part`);
    assert.equal((body.match(/ data-purchase-cta /g) ?? []).length, 3, `${code}: download buttons`);
    assert.equal((body.match(/<span data-purchase-cta-label>/g) ?? []).length, 3, `${code}: download icons survive localization`);
    // A curly brace left in the text means an emphasis marker was not turned into markup.
    const text = body.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '');
    assert.doesNotMatch(text, /[{}]/, `${code}: stray emphasis marker`);
  }
});

test('the opening separates the two thoughts in each language', () => {
  for (const { code } of LOCALES) {
    const copy = homeCopy(code);
    const body = main(renderHome(code));
    const lede = body.match(/<p class="hm-lede">([\s\S]*?)<\/p>/)[1];
    assert.equal(copy.hero.lede.length, 2, `${code}: the lede is two sentences`);
    // Each sentence whole in its own span, in order. Between them: a space in Latin text, nothing
    // after a full-width full stop.
    const [first, second] = copy.hero.lede.map(escapeHtml);
    const gap = copy.hero.lede[0].endsWith('。') ? '' : ' ';
    assert.equal(lede, `<span>${first}</span>${gap}<span>${second}</span>`, `${code}: lede lines`);
  }
  for (const { code } of LOCALES) assert.match(main(renderHome(code)), /<h1>[^<]+<em>[^<]+<\/em><\/h1>/, code);
});

test('the hero links to a local example with an accessible review switch and a download', () => {
  for (const { code } of LOCALES) {
    const body = main(renderHome(code));
    const example = body.slice(body.indexOf('id="flowcharts"'), body.indexOf('id="wireframes"'));
    const { flow } = homeCopy(code);
    assert.ok(body.includes(`href="#flowcharts">${escapeHtml(flow.example)}`), code);
    assert.match(example, /<input type="checkbox" id="finance-review" aria-controls="expense-flow-diagram" checked/, code);
    assert.ok(example.includes(`<label for="finance-review">${escapeHtml(flow.review)}</label>`), code);
    assert.match(example, /<svg id="expense-flow-diagram"/, code);
    assert.ok(example.includes(`href="${code === 'en' ? '.' : '/' + code}/download/"`), code);
    for (const name of ['submit', 'manager', 'threshold', 'finance', 'pay', 'yes', 'no']) {
      assert.ok(flow[name] && example.includes(`>${escapeHtml(flow[name])}</text>`), `${code} ${name}`);
    }
  }
});

test('every section stands once, in order, and the plans are the three in theirs', () => {
  for (const { code } of LOCALES) {
    const body = main(renderHome(code));
    const t = homeCopy(code);
    // One of each, top to bottom. A second copy of a section, or a section in the wrong place, is
    // a broken template, however well-formed the markup is.
    const order = ['data-scene="hero"', 'id="flowcharts"', 'id="wireframes"', 'id="agents"', 'class="hm-night hm-why-band"', 'class="hm-sec hm-steps-band"', 'id="gallery"', 'class="hm-local"', 'id="pricing"', 'data-scene="close"'];
    const positions = order.map((marker) => {
      assert.equal(body.split(marker).length - 1, 1, `${code}: ${marker} appears once`);
      return body.indexOf(marker);
    });
    assert.deepEqual(positions, [...positions].sort((a, b) => a - b), `${code}: section order`);
    for (const once of ['class="hm-plans hm-reveal"', 'class="hm-gallery hm-reveal"', 'class="hm-cards"', 'class="hm-facts hm-reveal"']) {
      assert.equal(body.split(once).length - 1, 1, `${code}: ${once} appears once`);
    }
    const plans = body.slice(body.indexOf('class="hm-plans hm-reveal"'), body.indexOf('data-scene="close"'));
    const names = [...plans.matchAll(/<div class="hm-plan[^"]*">\s*<h3>([^<]*)/g)].map((match) => match[1].trim());
    assert.deepEqual(names, [t.plans.free.name, t.plans.paid.name, t.plans.signature.name].map((name) => name.replace(/&/g, '&amp;')), `${code}: plans`);
  }
});

test('the wireframes section links directly to the local AI and BMPR guides', () => {
  for (const { code } of LOCALES) {
    const sketch = main(renderHome(code)).split('id="wireframes"')[1].split('</section>')[0];
    for (const path of ['ai-wireframe-tool', 'bmpr-import']) {
      assert.ok(sketch.includes(`href="${code === 'en' ? '.' : '/' + code}/${path}/"`), code);
    }
  }
});

test('English links are relative and the other languages stay inside their own tree', () => {
  const english = main(renderHome('en'));
  assert.match(english, /href="\.\/download\/"/);
  assert.match(english, /href="\.\/gallery\/redis\/#evidence"/);
  assert.match(english, /href="\.\/help\/agent-bridge\/"/);
  const chinese = main(renderHome('zh-CN'));
  assert.match(chinese, /href="\/zh-CN\/download\/"/);
  assert.match(chinese, /href="\/zh-CN\/help\/agent-bridge\/"/);
  // Gallery pages exist in English only, and say so to crawlers.
  assert.match(chinese, /href="\/gallery\/redis\/" hreflang="en"/);
});

test('the replay and its poster are files the site publishes', () => {
  const html = renderHome('en').match(/<video[^>]*data-home-replay[^>]*>[\s\S]*?<\/video>/)[0];
  const poster = html.match(/<video[^>]+poster="\.\/([^"]+)"/)[1];
  const source = html.match(/<source src="\.\/([^"]+)" type="video\/mp4"/)[1];
  assert.ok(existsSync(resolve(ROOT, poster)), poster);
  assert.ok(existsSync(resolve(ROOT, source)), source);
});

test('both captioned examples start closed and never join the gallery autoplay handler', () => {
  for (const { code } of LOCALES) {
    const body = main(renderHome(code));
    const t = homeCopy(code);
    const prefix = code === 'en' ? './assets/home/' : '/assets/home/';
    const project = 'expense-flow.wiremagic';
    assert.ok(existsSync(resolve(ROOT, 'assets/home', project)));
    assert.ok(body.includes(`download href="${prefix}${project}">${escapeHtml(t.flow.project)}`), code);
    assert.equal((body.match(/data-home-replay/g) ?? []).length, 1, code);
    const ids = [...body.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(ids).size, ids.length, `${code}: each control and clip has its own target`);
    const examples = [...body.matchAll(/<details class="hm-watch" id="([^"]+)">([\s\S]*?)<\/details>/g)];
    assert.deepEqual(examples.map((entry) => entry[1]), ['expense-flow', 'edit-with-codex'], code);
    for (const [, id, markup] of examples) {
      const expense = id === 'expense-flow';
      const copy = expense ? t.flow.replay : t.both.you.replay;
      const poster = id + (expense ? '.png' : '.jpg');
      const video = markup.match(/<video [^>]*>/)[0];
      assert.match(video, / controls /);
      assert.match(video, / preload="none"/);
      assert.doesNotMatch(video, /autoplay|data-home-replay|loop/);
      assert.ok(video.includes(`poster="${prefix}${poster}"`), code);
      assert.ok(markup.includes(`<source src="${prefix}${id}.mp4" type="video/mp4"`), code);
      for (const name of [poster, id + '.mp4']) assert.ok(existsSync(resolve(ROOT, 'assets/home', name)), name);
      for (const text of [copy.note, copy.title, copy.transcript]) {
        assert.ok(text && markup.includes(escapeHtml(text)), code);
      }
      assert.match(copy.note, expense ? /1\.3\.0/ : /1\.1\.0.*Codex/);
      assert.match(copy.transcript, expense ? /750.*500.*PNG/ : /Codex.*Apple Pay/);
    }
  }
});

test('both painted screens carry their canvases and the text stays ordinary markup', () => {
  for (const { code } of LOCALES) {
    const body = main(renderHome(code));
    assert.equal((body.match(/data-scene="(hero|close)"/g) ?? []).length, 2, `${code}: two scenes`);
    assert.equal((body.match(/data-scene-paint\b/g) ?? []).length, 2, code);
    assert.equal((body.match(/data-scene-brushes\b/g) ?? []).length, 2, code);
    assert.equal((body.match(/data-scene-card="(win|phone)"/g) ?? []).length, 2, `${code}: two cards`);
    if (code !== 'zh-CN' && code !== 'zh-TW') {
      assert.doesNotMatch(body, /data-scene-verse|data-scene-seal|seal-yours\.png/, code);
      assert.ok(body.includes(escapeHtml(homeCopy(code).plans.signature.sample)), code);
      continue;
    }
    assert.match(body, /data-scene-seal/, code);
    assert.match(body, /seal-yours\.png/, code);
    // The inscription has one element per character, so the brush can reveal them one by one.
    const verse = body.match(/data-scene-verse[^>]*>([\s\S]*?)<\/div>/)[1];
    assert.equal(verse.replace(/<[^>]+>/g, ''), code === 'zh-CN' ? '逸笔草草不求形似' : '逸筆草草不求形似');
    assert.equal((verse.match(/<span>/g) ?? []).length, 8, `${code}: verse`);
  }
});

test('the cut-down hand font holds every character the copy sets in it', () => {
  for (const { code } of LOCALES) assert.doesNotThrow(() => checkHandFont(code, homeCopy(code)), code);
  const copy = structuredClone(homeCopy('zh-CN'));
  copy.hero.heading = '一张画布，龘';
  assert.throws(() => checkHandFont('zh-CN', copy), /龘.*subset-hand-font/);
  // Latin headings are set in the serif, so the same character is fine there...
  const english = structuredClone(homeCopy('en'));
  english.hero.heading = 'One 龘';
  assert.doesNotThrow(() => checkHandFont('en', english));
  // ...but the name on the Signature card is written by hand in every language.
  english.plans.signature.sample = '龘';
  assert.throws(() => checkHandFont('en', english), /龘/);
});

test('the product sketch is a real export, published once per language at its stated size', () => {
  for (const { code } of LOCALES) {
    const body = main(renderHome(code));
    const [, source, width, height, alt] = body.match(/<a class="hm-sheet[^>]*>\s*<img src="[./]*([^"]+)" width="(\d+)" height="(\d+)" alt="([^"]+)"/);
    assert.equal(source, `assets/home/sketch/weekend-hikes.${code}.png`, code);
    assert.ok(alt.length > 40, `${code}: the picture is described`);
    // The PNG header holds the pixel size; a redrawn picture of another size must be stated anew.
    const header = readFileSync(resolve(ROOT, source));
    assert.equal(header.readUInt32BE(16), Number(width), `${code}: width`);
    assert.equal(header.readUInt32BE(20), Number(height), `${code}: height`);
    // The same sketch stands beside the page an agent built from it, in the same language.
    const [, pair, built] = body.match(/class="hm-built-sketch fl" src="[./]*([^"]+)"[\s\S]*?class="hm-built-page rl" src="[./]*([^"]+)"/);
    assert.equal(pair, source, `${code}: the built page is shown with this language's sketch`);
    assert.equal(built, `assets/home/built/weekend-hikes.${code}.jpg`, code);
    assert.ok(existsSync(resolve(ROOT, built)), built);
  }
});
