import { LOCALES, HELP_ROUTES, pagePath } from './i18n/manifest.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const languageSource = read('assets/site-language.js');
const ctx = { URL, URLSearchParams };
vm.runInNewContext(languageSource, ctx);
const language = ctx.WireMagicSiteLanguage;
const location = (search = '', pathname = '/purchase/') => ({ search, pathname });
const memory = value => ({ value, getItem() { return this.value; }, setItem(k, v) { this.value = v; } });

test('commerce locale is bounded, URL-first, optional-storage and never stores transaction data', () => {
  for (const code of language.locales) {
    const storage = memory('en');
    assert.equal(language.resolve(location(`?lang=${code}&handoff=private`), storage).locale, code);
    assert.equal(storage.value, code);
    assert.equal(language.resolve(location(''), storage).locale, code);
  }
  for (const query of ['?lang=fr&lang=fr', '?lang=fr&lang=de', '?lang=bad', '?lang=https://evil.test', '?lang=%253Cscript%253E', '?lang=']) {
    const storage = memory('ja');
    assert.equal(language.resolve(location(query), storage).locale, 'en');
    assert.equal(storage.value, 'ja');
  }
  assert.equal(language.resolve(location('?lang=zh%2DCN'), memory('en')).locale, 'zh-CN');
  for (const storage of [undefined, null, {getItem() {throw Error();}, setItem() {throw Error();}}, {getItem(){return 'de';},setItem(){throw Error();}}]) {
    assert.equal(language.resolve(location('?lang=fr'), storage).locale, 'fr');
    assert.doesNotThrow(() => language.resolve(location(), storage));
  }
  assert.equal(language.resolve(location('', '/zh-TW/pricing/'), memory('en')).locale, 'zh-TW');
});

test('same-page language switching preserves context without putting it into other destinations', () => {
  const base = 'https://wiremagic.ai/purchase/?plan=plus&offer=plus_intro&handoff=private#checkout';
  assert.equal(language.href('#main', 'de', base), '#main');
  const switched = new URL(language.switchUrl(base, 'de')); 
  assert.equal(switched.searchParams.get('handoff'), 'private');
  assert.equal(switched.hash, '#checkout');
  assert.equal(switched.searchParams.get('lang'), 'de');
  assert.equal(language.href('/account/', 'de', base), '/account/?lang=de');
  assert.equal(language.href('/billing/success/', 'de', base), '/billing/success/?lang=de');
  assert.equal(language.href('/pricing/', 'de', base, true), '/de/pricing/');
  for (const {code} of LOCALES) for (const route of HELP_ROUTES) {
    assert.equal(language.href('/'+route+'/#activate',code,base,true),pagePath(code,route)+'#activate');
  }
  assert.equal(language.href('/help/unpublished/', 'de', base, true), '/help/unpublished/');
  assert.equal(language.href('https://checkout.stripe.com/a', 'de', base), 'https://checkout.stripe.com/a');
  assert.equal(language.switchUrl(base, 'https://evil.test'), base);
});

function runtime(code) {
  const c = { URL, URLSearchParams, Intl, console };
  for (const file of ['commerce-messages','commerce-locale','purchase-pricing']) vm.runInNewContext(read(`assets/${file}.js`), c);
  c.WireMagicCommerceLocale = c.WireMagicCommerceLocale.create(code);
  c.WireMagicSiteLanguage = { locale: code };
  c.window = c;
  c.document = { documentElement: { dataset: {} } };
  // Evaluate actual renderer functions without invoking browser bootstrapping.
  vm.runInNewContext(read('assets/site.js').replace(/^init\w+\(\);$/gm, ''), c);
  return c;
}
const en = JSON.parse(read('scripts/i18n/commerce-locales/en.json'));

test('every commerce dictionary covers static content and all runtime keys with exact placeholders', () => {
  for (const code of language.locales) {
    const dict = JSON.parse(read(`scripts/i18n/commerce-locales/${code}.json`));
    assert.deepEqual(Object.keys(dict).sort(), Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      assert.ok(dict[key]?.trim(), `${code}: ${key}`);
      assert.deepEqual([...dict[key].matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort(), [...key.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort());
      assert.equal(dict[key].includes('<script'), false);
      assert.deepEqual(dict[key].match(/USD \$\d+(?:\.\d+)?/g), key.match(/USD \$\d+(?:\.\d+)?/g), `${code}: monetary copy ${key}`);
      if (key.includes('December 31, 2026')) {
        for (const token of ['2026', '31', '23:59', 'UTC', '12']) assert.ok(dict[key].includes(token), `${code}: missing deadline token ${token}`);
      } else if (/\d/.test(key)) {
        assert.deepEqual((dict[key].match(/\d+(?:\.\d+)?/g) || []).sort(), (key.match(/\d+(?:\.\d+)?/g) || []).sort(), `${code}: numeric copy ${key}`);
      }
    }
  }
  for (const file of ['assets/site.js','assets/account-devices.js']) {
    for (const match of read(file).matchAll(/commerceText\("((?:[^"\\]|\\.)*)"/g)) {
      const key = JSON.parse(`"${match[1]}"`);
      assert.ok(Object.hasOwn(en, key), `Missing key ${file}: ${key}`);
    }
  }
});

test('all four commerce pages have translations for static text and accessible labels', () => {
  const c = runtime('en');
  const messages = c.WireMagicCommerceMessages.en;
  const unchanged = new Set(['WireMagic', 'Classic', 'Plus', 'Pro', 'you@example.com', 'support@wiremagic.ai', 'Sold through Link, LLC', 'Yibi AI LLC', 'LINK.COM* WIREMAGIC', 'Free', 'LINK.COM*WIREMAGIC', 'LINK.COM*', '·', '—', '.', '↳']);
  const decode = text => text.replace(/&mdash;/g, '—').replace(/&copy;/g, '©').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
  const missing = [];
  const covered = (text, route) => {
    const key = decode(text).replace(/\s+/g, ' ').trim();
    if (!key || unchanged.has(key) || /^[\d$.,/\s]+$/.test(key)) return;
    if (!Object.hasOwn(messages, key)) missing.push(`${route}: ${key}`);
  };
  for (const route of ['purchase', 'account', 'billing/success', 'billing/cancel']) {
    const html = read(`${route}/index.html`);
    covered(html.match(/<title>([\s\S]*?)<\/title>/)[1], route);
    // Controlled static templates: omit exactly the runtime's non-translatable subtrees.
    const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/)[1]
      .replace(/<!--[^]*?-->/g, '')
      .replace(/<(script|style|svg)\b[^]*?<\/\1>/gi, '')
      .replace(/<details class="language-menu">[^]*?<\/details>/g, '');
    for (const token of body.matchAll(/<[^>]+>|([^<]+)/g)) {
      if (token[1]) covered(token[1], route);
      else for (const attribute of token[0].matchAll(/(?:aria-label|placeholder|title|alt)="([^"]*)"/g)) covered(attribute[1], route);
    }
  }
  assert.deepEqual(missing, [], 'Untranslated static commerce copy');
});

test('all canonical price selections translate without changing monetary fields or the selection/body', () => {
  for (const code of language.locales) {
    const c=runtime(code), p=c.WireMagicPurchasePricing, dict=JSON.parse(read(`scripts/i18n/commerce-locales/${code}.json`));
    for(const plan of ['classic','plus','studio'])for(const interval of (plan==='classic'?[null]:['monthly','annual']))for(const subscriptionKind of (plan==='classic'?[null]:['standard','classic_addon']))for(const offer of ['standard','classic_launch','plus_intro']) {
      let selection;try{selection=p.makeSelection({plan,interval,subscriptionKind,offer},Date.parse('2026-10-13'),true);}catch{continue;}
      const original=p.describe(selection), translated=c.commerceQuote(original);
      for(const field of ['price','unitAmount','amountOff','firstChargeAmount'])assert.equal(translated[field],original[field]);
      for(const field of ['name','tagline','billing','renewal','offerCopy'])if(original[field]&&!['Classic','Plus','Pro'].includes(original[field])) {
        assert.ok(Object.hasOwn(en,original[field]),`${code}: ${field} ${original[field]}`);
        assert.equal(translated[field],dict[original[field]]);
      }
      for(const point of original.points)assert.ok(Object.hasOwn(dict,point));
      assert.equal(Object.hasOwn(p.checkoutBody(selection),'lang'),false);
    }
    assert.throws(()=>p.fromSearch('?plan=plus&offer=plus_intro&interval=monthly&lang='+code),{code:'billing_offer_expired'});
    const selection=p.fromSearch('?plan=plus&offer=standard&interval=monthly&lang='+code);
    assert.equal(selection.offer,'standard');assert.equal(Object.hasOwn(selection,'lang'),false);
  }
});

class Element {
  constructor(){this.children=new Map();this.textContent='';this.hidden=false;this.disabled=false;this.dataset={};}
  querySelector(key){if(!this.children.has(key))this.children.set(key,new Element());return this.children.get(key);}
  hasAttribute(){return false;}
  setAttribute(){}
}
const phases=['checking','ready','recoverable','processing','terminal','reconfirm','blocked','starting','opening','redirecting','changing'];
const statuses=['active','ready_for_checkout','checkout_created','processing','email_pending','failed','expired','canceled','refunded','unknown'];
const errors=['billing_network_error','billing_checkout_change_failed','billing_intro_offer_not_eligible','billing_offer_expired','billing_price_confirmation_required','billing_public_purchase_disabled','billing_checkout_paused'];

test('eight languages retain purchase recovery states and actions while translating every rendered message', () => {
  for(const code of language.locales) {
    const c=runtime(code);
    for(const phase of phases)for(const status of statuses)for(const error of errors) {
      const root=new Element();
      c.renderPurchaseFlowPanel(root,{phase,current:{status},error:{code:error},canSubmit:false,canRetry:true,canResume:false,canReconfirm:true,canChangePlan:false});
      const panel=root.querySelector('[data-purchase-flow-panel]');
      const title=panel.querySelector('[data-flow-title]').textContent;
      assert.ok(title,`${code} ${phase}`);
      if(code!=='en')assert.ok(!Object.hasOwn(en,title),`English title leaked: ${code}/${phase}/${title}`);
      assert.equal(panel.querySelector('[data-flow-retry]').disabled,false);
      assert.equal(panel.querySelector('[data-flow-resume]').disabled,true);
      assert.equal(panel.querySelector('[data-flow-change-plan]').hidden,true);
    }
    for(const status of statuses) {
      const result=c.statusPresentation(status);
      if(code!=='en')assert.equal(Object.hasOwn(en,result.copy),false,`${code} status ${status}`);
    }
    assert.equal(c.commerceText('Remove access from {name}',{name:'<img onerror=alert(1)>'}).includes('<img onerror=alert(1)>'),true);
    // Interpolation stays a plain string; actual renderers assign only textContent.
    assert.equal(read('assets/commerce-locale.js').includes('innerHTML'),false);
  }
});

test('consent structure, checkout protocol and private return-page indexing remain intact', () => {
  const html=read('purchase/index.html');
  for(const name of ['terms','digitalDelivery']) {
    const input=html.match(new RegExp(`<input\\b[^>]*name="${name}"[^>]*>`))[0];
    assert.match(input,/\brequired\b/);assert.match(input,/\bdisabled\b/);assert.doesNotMatch(input,/\bchecked\b/);
  }
  for(const route of ['purchase','account','billing/success','billing/cancel']) {
    assert.match(read(`${route}/index.html`),/name="robots" content="noindex/);
    assert.doesNotMatch(read('sitemap.xml'),new RegExp(`<loc>https://wiremagic.ai/${route}/`));
  }
});

test('Google return paths keep the deployed backend allowlist and restore locale from preference', () => {
  const c=runtime('fr');
  const url=new URL(c.googleLoginStartUrl('/purchase/?plan=plus&offer=plus_intro&interval=monthly&lang=fr&handoff=wm_handoff_123456789012345'), 'https://api.wiremagic.ai');
  const target=new URL(url.searchParams.get('return'), 'https://wiremagic.ai');
  assert.equal(target.searchParams.has('lang'),false);
  assert.equal(target.searchParams.get('offer'),'plus_intro');
  assert.equal(target.searchParams.get('handoff'),'wm_handoff_123456789012345');
  assert.equal(new URL(c.googleLoginStartUrl('/account/?lang=fr'),'https://api.wiremagic.ai').searchParams.get('return'),'/account/');
});

test('all published marketing and commerce pages load language routing before site initialization', async () => {
  const { PUBLIC_SITE_PATHS } = await import('./assert-public-site-tree.mjs');
  for (const file of PUBLIC_SITE_PATHS.filter(file=>file.endsWith('.html'))) {
    const html=read(file);
    if(!html.includes('assets/site.js'))continue;
    assert.ok(html.includes('assets/site-language.js'),`${file}: missing language routing`);
    assert.ok(html.indexOf('assets/site-language.js')<html.indexOf('assets/site.js'),`${file}: wrong boot order`);
  }
});

test('account status, device actions and user-supplied names stay safe and localized', () => {
  for(const code of language.locales) {
    const c=runtime(code);
    for(const status of ['active','past_due','grace','revoked','inactive']) {
      const value=c.accountStatusLabel({status});
      if(code!=='en')assert.equal(Object.hasOwn(en,value),false,`${code}: ${status}`);
    }
    const rawName='<img src=x onerror=alert(1)>';
    let confirmation='';c.confirm=text=>{confirmation=text;return false;};
    assert.equal(c.confirmAccountDeviceRelease({deviceName:rawName}),false);
    assert.ok(confirmation.includes(rawName));
    assert.ok(!confirmation.includes('{name}'));
    vm.runInNewContext(read('assets/account-devices.js'),c);
    const status={textContent:'',dataset:{}};
    const count={textContent:''};
    const list={replaceChildren(){},append(){},querySelectorAll(){return[];}};
    const view=c.WireMagicAccountDevices.createView({document:{createElement(){return{};}},status,count,list});
    for(const method of ['renderLoading','renderError','renderReleaseError']) {
      view[method]();
      if(code!=='en')assert.equal(Object.hasOwn(en,status.textContent),false,`${code}: ${method}`);
    }
    view.renderDevices({devices:[],activeCount:0,deviceLimit:2},()=>{});
    assert.ok(count.textContent.includes('0')&&count.textContent.includes('2'));
    view.renderReleaseSuccess(true);
    if(code!=='en')assert.equal(Object.hasOwn(en,status.textContent),false);
  }
});

test('all eight locales retain the lifetime promise in purchase, account and pricing runtime copy', () => {
  const accountKey = 'Lifetime desktop license, including all future version updates. AI credits come from Plus or Pro.';
  const updateKey = 'All future version updates included';
  for (const {code} of LOCALES) {
    const c = runtime(code);
    const dict = JSON.parse(read(`scripts/i18n/commerce-locales/${code}.json`));
    const selection = c.WireMagicPurchasePricing.makeSelection({plan: 'classic'}, Date.parse('2026-10-22T00:00:00Z'));
    const quote = c.WireMagicPurchasePricing.describe(selection);
    const localized = c.WireMagicCommerceLocale.quote(quote);
    assert.equal(localized.billing, dict['Buy once. Use forever.'], code);
    assert.ok(localized.points.includes(dict[updateKey]), code);
    assert.equal(c.accountPlanNote({plan:'classic',status:'active',allowedMajorVersion:1}), dict[accountKey], code);
    assert.ok(!Object.keys(dict).some(key => /current major version|this major version|1\.x/.test(key)), code);
  }
});

test('all paid plans include personal signatures and only Signature promises permanent exports', () => {
  for (const code of language.locales) {
    const c = runtime(code), pricing = c.WireMagicPurchasePricing;
    const dict = JSON.parse(read(`scripts/i18n/commerce-locales/${code}.json`));
    for(const plan of ['signature','plus','pro']){
      const quote = pricing.describe(pricing.fromSearch('?plan='+plan));
      const localized = c.commerceQuote(quote);
      assert.ok(localized.points.includes(dict['Your name and seal on PNG and PDF exports']));
      assert.equal(localized.points.includes(dict['Keep professional exports even after a subscription ends.']),plan==='signature');
      assert.ok(localized.points.includes(dict['Use on up to '+(plan==='pro'?3:2)+' devices']));
      assert.ok(!Object.keys(dict).some(k=>k.includes('at most two active professional devices')||k.startsWith('Billed yearly · equivalent')));
    }
  }
});
