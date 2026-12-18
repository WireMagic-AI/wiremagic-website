/**
 * @file help-i18n — Help topic parity, durable deep links and localized journeys.
 * @module website/tests
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { LOCALES, HELP_ROUTES, ROUTES, pagePath } from './i18n/manifest.mjs';
import { helpCopy, validateHelpCopy, renderHelp } from './i18n/help.mjs';
const read=(code,route)=>readFileSync(new URL('..'+pagePath(code,route)+'index.html',import.meta.url),'utf8');
const main=html=>html.match(/<main\b[\s\S]*?<\/main>/)[0];
const structure=html=>[...main(html).matchAll(/<([\w-]+)([^>]*)>/g)].map(([,tag,attrs])=>[tag,attrs.match(/class="([^"]+)"/)?.[1]??'',attrs.match(/id="([^"]+)"/)?.[1]??'']);
const links=html=>[...html.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(m=>m[1].replace(/^\/(?:zh-CN|zh-TW|ja|de|fr|es|pt-BR)\//,'/').replace(/\?lang=[\w-]+/,''));

test('missing help topics, prose and inline links fail instead of falling back to English',()=>{
  for(const {code} of LOCALES)assert.doesNotThrow(()=>validateHelpCopy(helpCopy[code],code));
  const missing=structuredClone(helpCopy.fr);delete missing['ai-basics'];
  assert.throws(()=>validateHelpCopy(missing,'fr'),/pages differ/);
  const paragraph=structuredClone(helpCopy.ja);delete paragraph['purchase-and-account'].missing2;
  assert.throws(()=>validateHelpCopy(paragraph,'ja'),/keys differ/);
  const token=structuredClone(helpCopy.de);token['install-and-update'].choose=token['install-and-update'].choose.replace('{download}','Download');
  assert.throws(()=>validateHelpCopy(token,'de'),/links differ/);
});

test('all help languages retain complete English sections, lists, tables and destinations',()=>{
  for(const route of HELP_ROUTES){
    const english=read('en',route);
    for(const {code} of LOCALES){
      const html=read(code,route);
      assert.equal(html,renderHelp(code,route),`${code}/${route}: stale generated help`);
      assert.deepEqual(structure(html),structure(english),`${code}/${route}: missing structure`);
      assert.deepEqual(links(main(html)),links(main(english)),`${code}/${route}: missing journey`);
      assert.equal((html.match(/<h1\b/g)??[]).length,1);
      assert.doesNotMatch(main(html),/\{\w+\}|undefined|\[object Object\]/);
      const nav=html.match(/<nav class="site-nav"[\s\S]*?<\/nav>/)[0];
      const current=nav.match(/<a href="([^"]+)"[^>]*aria-current="page"/)[1];
      assert.equal(new URL(current,'https://wiremagic.ai'+pagePath(code,route)).pathname,pagePath(code,'help'));
      const graph=JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
      assert.equal(graph.find(n=>n['@type']==='WebPage').inLanguage,code);
      assert.ok(graph.find(n=>n['@type']==='BreadcrumbList'));
    }
  }
});

test('existing BMPR evidence anchors remain accessible in every language',()=>{
  for(const {code} of LOCALES){
    const html=read(code,'help/open-bmpr-files');
    for(const anchor of ['import-report','sample-notes'])assert.ok(html.includes(`id="${anchor}"`));
    assert.ok(html.includes('/assets/bmpr-migration/README.txt?v=20261219"'));
  }
});

test('AI help distinguishes welcome credits, single-page references and multi-page changes',()=>{
  for(const {code} of LOCALES){
    const topic=helpCopy[code]['ai-basics'];
    assert.match(topic.plans,/10\D+7/u,code);
    for(const tier of ['Plus','Pro'])assert.ok(topic.plans.includes(tier),code);
    assert.match(topic.page,/2[–〜～-]6/u,code);
    const labels = {
      'zh-CN': ['多页原型', '修改已有页面'],
      'zh-TW': ['多頁原型', '修改現有頁面'],
      es: ['Varias páginas', 'Editar páginas existentes'],
    }[code] ?? ['Multi-page', 'Edit existing pages'];
    for (const label of labels) assert.ok(topic.page.includes(label), code + ' ' + label);
    assert.match(topic.references,/PDF.*DOCX.*Markdown.*TXT/u,code);
    const html=main(renderHelp(code,'help/ai-basics'));
    for(const id of ['first-draft','revisions','references','multi-page','plans','credits']){
      assert.ok(html.includes(`id="${id}"`)&&html.includes(`href="#${id}"`),`${code}: ${id}`);
    }
    const importHelp=main(renderHelp(code,'help/open-bmpr-files'));
    const convert=importHelp.split('id="convert"')[1].split('</section>')[0];
    assert.ok(convert.includes(`href="${pagePath(code,'help/ai-basics')}"`),code);
  }
});

test('BMPR quick start offers the app and the original sample before the contents',()=>{
  const sample='/assets/bmpr-migration/account-settings-migration.bmpr';
  assert.ok(read('en','bmpr-import').includes(sample.slice(1)), 'reuse the published BMPR sample');
  assert.ok(readFileSync(new URL('..'+sample,import.meta.url)).length>0);
  for(const {code} of LOCALES){
    const html=main(read(code,'help/open-bmpr-files'));
    const intro=html.split('<nav class="help-on-page"')[0].split('<article class="docs-article">')[1];
    const actions=[...intro.matchAll(/<a [^>]+>/g)].map(([tag])=>tag);
    assert.equal(actions.length,2,code);
    assert.ok(actions[0].includes(`href="${pagePath(code,'download')}"`),code);
    assert.match(actions[0],/ data-purchase-cta\b/);
    assert.ok(actions[1].includes(`href="${sample}"`),code);
    assert.match(actions[1],/ download\b/);
    assert.doesNotMatch(actions[1],/data-purchase-cta|data-download-platform/);
    assert.match(intro,/Team members.*Team directory.*\.wiremagic/);
  }
});

test('localized marketing pages route all help links to their own language',()=>{
  for(const {code} of LOCALES.filter(l=>l.code!=='en'))for(const route of ROUTES){
    const html=read(code,route);
    const helpLinks=[...html.matchAll(/<a\b[^>]*href="([^"]*\/help\/[^"?#]*(?:[?#][^"]*)?)"[^>]*>/g)];
    assert.ok(helpLinks.length,`${code}/${route}: no help entry`);
    for(const [tag,href] of helpLinks){
      assert.ok(href.startsWith(`/${code}/help/`),`${code}/${route}: ${href}`);
      assert.doesNotMatch(tag,/hreflang="en"/);
    }
  }
});
