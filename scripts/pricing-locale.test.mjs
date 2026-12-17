import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { LOCALES, pagePath } from './i18n/manifest.mjs';
import { pricingCopy, renderPricing, validatePricingCopy } from './i18n/pricing.mjs';
import { languageMenu } from './i18n/render.mjs';
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const site = read('assets/site.js');
const canonical = read('assets/purchase-pricing.js');
const adapter = read('assets/pricing-locale.js');
const decode = s => s.replaceAll('&amp;', '&').replaceAll('&#39;', "'").replaceAll('&quot;', '"');
const numbers = s => s.match(/\d+(?:\.\d+)?/g) ?? [];
const dollarAmounts = s => s.match(/\$\d+(?:\.\d+)?/g) ?? [];

test('the shared handwriting subset covers every signature sample and East Asian pricing headline', () => {
  const chars = new Set(read('scripts/site/hand-font-chars.txt'));
  for (const { code } of LOCALES) {
    const html = code === 'en' ? read('pricing/index.html') : renderPricing(code, 'English', read('pricing/index.html'));
    const samples = [html.match(/class="tier-signline"><span>([^<]+)/)[1]];
    if (['zh-CN', 'zh-TW', 'ja'].includes(code)) samples.push(html.match(/<h1>([^<]+)/)[1]);
    for (const sample of samples) {
      const missing = [...decode(sample)].filter(char => !chars.has(char));
      assert.deepEqual(missing, [], code + ': missing handwriting glyphs in ' + sample);
    }
  }
});

test('pricing translations preserve all published dollar amounts and numerical entitlements', () => {
  const reference = Object.keys(pricingCopy['zh-CN'].messages);
  for (const [code, data] of Object.entries(pricingCopy)) {
    assert.deepEqual(Object.keys(data.messages), reference, code);
    assert.deepEqual(Object.keys(data.runtime), Object.keys(pricingCopy['zh-CN'].runtime), code);
    for (const [english, translated] of Object.entries(data.messages)) {
      assert.ok(translated.trim(), `${code}: ${english}`);
      assert.deepEqual(dollarAmounts(translated), dollarAmounts(english), `${code}: ${english}`);
      for (const value of numbers(english)) assert.ok(numbers(translated).includes(value), `${code}: missing ${value} in ${english}`);
    }
    for (const [key, value] of Object.entries(data.runtime)) {
      assert.deepEqual(value.match(/\{\w+\}/g)?.sort(), pricingCopy['zh-CN'].runtime[key].match(/\{\w+\}/g)?.sort(), `${code}: ${key}`);
      assert.doesNotMatch(value, /\$\d|USD\s*\d/, 'runtime prices must come from quotes');
    }
    const source = read('pricing/index.html');
    assert.throws(() => renderPricing(code, 'English', source.replace('Every idea deserves a page.', 'Untranslated new pricing message')), /Missing pricing translation/);
    assert.throws(() => renderPricing(code, 'English', source.replace('data-pricing-page', 'data-other-page')), /main is missing/);
  }
});

test('pricing runtime rejects missing, empty, unexpected and malformed template fields at build time', () => {
  const original = pricingCopy['zh-TW'];
  for (const mutate of [
    data => { delete data.runtime.yearUnit; },
    data => { data.runtime.annualBilling = ''; },
    data => { data.runtime.surprise = 'unexpected'; },
    data => { data.runtime.monthlyBilling = '{renwal}'; },
    data => { data.runtime.monthlyBilling += ' {extra}'; },
    data => { data.runtime.monthlyBilling += ' {'; }
  ]) {
    const data = structuredClone(original); mutate(data);
    assert.throws(() => validatePricingCopy(data, 'fixture'), /pricing/);
  }
});

test('static pricing has identical purchase hooks, valid root targets and localized download fallbacks', () => {
  const hooks = html => [...html.matchAll(/data-(?:plan-(?:link|price|price-unit|billing|offer)|addon-plan)="[^"]*"/g)].map(m => m[0]);
  const english = read('pricing/index.html');
  const sandbox = { URLSearchParams };
  vm.runInNewContext(canonical, sandbox);
  for (const { code } of LOCALES.filter(l => l.code !== 'en')) {
    const html = read(`${code}/pricing/index.html`);
    assert.deepEqual(hooks(html), hooks(english), code);
    for (const [, raw] of html.matchAll(/data-purchase-href="([^"]+)"/g)) {
      const url = new URL(decode(raw), `https://wiremagic.ai/${code}/pricing/`);
      if (url.pathname.includes('purchase')) {
        assert.equal(url.pathname, '/purchase/');
        assert.doesNotThrow(() => sandbox.WireMagicPurchasePricing.fromSearch(url.search, Date.parse('2026-10-13T00:00:00Z')));
      }
    }
    for (const [, href] of html.matchAll(/data-early-access-href="([^"]+)"/g)) assert.equal(href, `/${code}/download/`);
    assert.doesNotMatch(html, /plans-checkout-language/);
    assert.match(html, /assets\/site-language\.js/);
    assert.match(html, /href="\/refund\/" hreflang="en"/);
    assert.doesNotMatch(languageMenu(code, 'pricing'), /handoff|\?/);
  }
});

// A small DOM fixture executes the real pricing and CTA hooks against generated
// HTML. Browser acceptance separately checks layout and native input behavior.
function harness(code, enabled, now, handoff) {
  const html = read(`${pagePath(code, 'pricing').slice(1)}index.html`);
  const location = new URL(`https://wiremagic.ai${pagePath(code, 'pricing')}${handoff ? '?handoff=wm_handoff_test_123456789012345' : ''}`);
  class Element {
    constructor(tag, raw, content) {
      this.tag = tag; this.attributes = {}; this.dataset = {}; this.events = {};
      for (const [, key, value = ''] of raw.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
        this.attributes[key] = decode(value);
        if (key.startsWith('data-')) this.dataset[key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = decode(value);
      }
      this.textContent = decode(content); this.value = this.attributes.value;
      this.hidden = 'hidden' in this.attributes; this.checked = 'checked' in this.attributes;
    }
    get href() { return new URL(this.attributes.href, location).href; }
    set href(value) { this.attributes.href = value; }
    addEventListener(name, fn) { this.events[name] = fn; }
    setAttribute(name, value) { this.attributes[name] = value; }
    querySelector(selector) { return selector === '[data-purchase-cta-label]' ? null : find(selector); }
    querySelectorAll(selector) { return all(selector); }
  }
  class Anchor extends Element {}
  class Input extends Element {}
  const nodes = [...html.matchAll(/<([a-z][\w-]*)\b([^>]*)>([^<]*)/g)].map(([, tag, raw, content]) =>
    new (tag === 'a' ? Anchor : tag === 'input' ? Input : Element)(tag, raw, content));
  const all = selector => nodes.filter(node => {
    if (selector === '.tier-old-price') return (node.attributes.class ?? '').split(' ').includes('tier-old-price');
    if (selector.startsWith('#')) return node.attributes.id === selector.slice(1);
    const match = selector.match(/^(\w+)?\[([\w-]+)(?:=['"]([^'"]*)['"])?\](:checked)?$/);
    assert.ok(match, `unsupported fixture selector ${selector}`);
    return (!match[1] || node.tag === match[1]) && match[2] in node.attributes &&
      (match[3] === undefined || node.attributes[match[2]] === match[3]) && (!match[4] || node.checked);
  });
  const find = selector => all(selector)[0] ?? null;
  const events = [], windowEvents = {};
  let time = now;
  class Clock extends Date { static now() { return time; } }
  const window = { location, addEventListener: (name, fn) => { windowEvents[name] = fn; } };
  const context = vm.createContext({ window, URL, URLSearchParams, Date: Clock, Intl, HTMLAnchorElement: Anchor, HTMLInputElement: Input,
    document: { querySelector: find, querySelectorAll: all },
    analytics: { currentPageSurface: () => 'pricing', surfaceForUrl: href => new URL(href).pathname === '/purchase/' ? 'purchase' : 'download',
      track: (name, properties) => events.push({ name, properties }) },
    purchaseEnabled: enabled,
    PURCHASE_HANDOFF_TOKEN_PATTERN: /^wm_handoff_[A-Za-z0-9._-]{13,2037}$/,
    PUBLIC_PLAN_TO_INTERNAL: { signature:'classic', classic: 'classic', plus: 'plus', pro: 'studio', studio: 'studio' },
    INTERNAL_PLAN_TO_PUBLIC: { classic: 'classic', plus: 'plus', studio: 'pro' }
  });
  vm.runInContext(canonical + '\n' + adapter, context);
  context.purchasePricing = context.WireMagicPurchasePricing;
  const names = ['purchaseSelectionHref', 'siteLanguageHref', 'initPurchaseCtas', 'initPricingPage', 'selectedPricingInterval', 'setCtaLabel', 'setText', 'publicPlanSlug',
    'readPurchaseHandoffToken', 'isPurchaseHandoffToken', 'appendPurchaseHandoffToken', 'purchaseCtaAnalyticsProperties',
    'purchaseCtaAction', 'purchaseSelectionFromHref', 'normalizePlanCode'];
  for (const name of names) {
    const start = site.indexOf(`function ${name}(`);
    assert.ok(start >= 0);
    const next = site.slice(start + 1).search(/\n(?:async )?function /);
    vm.runInContext(site.slice(start, next < 0 ? undefined : start + 1 + next), context);
  }
  assert.ok(find('[data-pricing-page]'), 'fixture pricing root');
  assert.ok(context.purchasePricing, 'fixture pricing catalog');
  vm.runInContext('initPurchaseCtas(); initPricingPage();', context);
  assert.ok(all("input[name='pricingInterval']").every(node => node.events.change), 'fixture listeners initialized');
  return { find, all, events, location, windowEvents, pricing: context.purchasePricing,
    advance(value) { time = value; windowEvents.pageshow(); },
    interval(value, event = 'change') {
      for (const input of all("input[name='pricingInterval']")) input.checked = input.value === value;
      all("input[name='pricingInterval']").find(input => input.value === value).events[event]();
    }
  };
}

const before = Date.parse('2026-10-13T00:00:00Z');
const cutoff = Date.parse('2027-01-01T00:00:00Z');
for (const { code } of LOCALES) {
  test(`${code}: enabled/disabled, intervals, expiry, owner add-ons and handoff keep canonical selections`, () => {
    for (const enabled of [false, true]) for (const handoff of [false, true]) for (const now of [before, cutoff, cutoff + 1]) {
      const h = harness(code, enabled, now, handoff);
      assert.equal(h.find("[data-plan-price='plus']").textContent, '$9');
      assert.equal(h.find("[data-plan-price='studio']").textContent, '$19');
      assert.equal(h.find("input[name='pricingInterval']:checked").value, 'monthly');
      assert.equal(h.find('#intro-offer-terms'), null);
      for (const interval of ['annual', 'monthly']) {
        h.interval(interval);
        assert.equal(h.find('[data-plus-intro-promotion]'), null);
        assert.equal(h.find("[data-plan-price='classic']").textContent, '$49');
        assert.equal(h.find("[data-plan-offer='classic']"), null);
        assertSelection(h.find("[data-plan-link='classic']"), h.pricing.makeSelection({plan:'signature'}, now));
        assert.throws(() => h.pricing.fromSearch('?plan=classic', now));
        for (const plan of ['plus', 'studio']) {
          const selection = h.pricing.makeSelection({ plan, interval }, now);
          const quote = h.pricing.describe(selection);
          assert.equal(h.find(`[data-plan-price='${plan}']`).textContent, quote.cardPrice);
          assert.equal(selection.offer,'standard');
          assert.equal(quote.cardPrice, plan === 'plus' ?
            interval === 'annual' ? '$90' : '$9' : interval === 'annual' ? '$190' : '$19');
          const words = code === 'en'
            ? { monthUnit:'/month', yearUnit:'/year', annualBilling:'Billed yearly', monthlyBilling:'Billed monthly' }
            : pricingCopy[code].runtime;
          assert.equal(h.find(`[data-plan-price-unit='${plan}']`).textContent,
            interval === 'annual' ? words.yearUnit : words.monthUnit);
          if (plan === 'plus') {
            assert.equal(h.find("[data-plan-billing='plus']").textContent,
              interval === 'annual' ? words.annualBilling : words.monthlyBilling);
          }
          assertSelection(h.find(`[data-plan-link='${plan}']`), selection);
        }
        assert.equal(h.all('[data-addon-plan]').length, 0);
        assert.equal(h.find('[data-plus-intro-link]'), null);
        function assertSelection(link, expected) {
          const purchase = new URL(link.dataset.purchaseHref, h.location);
          assert.equal(purchase.pathname, '/purchase/');
          assert.equal(purchase.searchParams.get('handoff'), handoff ? 'wm_handoff_test_123456789012345' : null);
          assert.equal(JSON.stringify(h.pricing.fromSearch(purchase.search, now)), JSON.stringify(expected));
          const actual = new URL(link.href);
          assert.equal(actual.pathname, enabled ? '/purchase/' : pagePath(code, 'download'));
          if (enabled) assert.equal(actual.href, purchase.href);
          else { assert.equal(actual.search, ''); assert.equal(link.textContent, link.dataset.earlyAccessLabel); }
        }
      }
      assert.equal(h.events.length, 2, 'only change events record interval changes');
      h.interval('annual', 'input'); h.windowEvents.pageshow();
      assert.equal(h.events.length, 2, 'input and pageshow do not duplicate analytics');
      h.find("[data-plan-link='plus']").events.click();
      const event = h.events.at(-1);
      assert.equal(event.name, 'website.cta_clicked');
      assert.equal(event.properties.sourceSurface, 'pricing');
      assert.equal(event.properties.targetSurface, enabled ? 'purchase' : 'download');
      assert.equal(event.properties.plan, 'plus');
      assert.equal(event.properties.billingInterval, 'annual');
    }
  });
}

test('restoring a pricing page across the old cutoff keeps regular prices and links', () => {
  for (const { code } of LOCALES) {
    const h = harness(code, true, before, false);
    h.interval('monthly');
    assert.equal(h.find("[data-plan-price='plus']").textContent, '$9');
    assert.equal(h.find("[data-plus-intro-promotion]"), null);
    h.advance(cutoff);
    assert.equal(h.find("[data-plan-price='plus']").textContent, '$9');
    // Signature is independent of the old campaign.
    assert.equal(h.find("[data-plan-price='classic']").textContent, '$49');
    assert.equal(h.pricing.describe(h.pricing.makeSelection({ plan: 'classic' }, cutoff)).cardPrice, '$129');
    assert.equal(h.find('[data-plus-intro-promotion]'), null);
    assert.equal(h.find("#intro-offer-terms"), null);
    assert.ok(h.find("[data-plan-link='plus']").href.includes("offer=standard"));
    assert.equal(h.events.length, 1);
  }
});
