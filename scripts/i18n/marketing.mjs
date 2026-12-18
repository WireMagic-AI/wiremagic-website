/**
 * @file marketing — Complete localized marketing layouts using the English site's components.
 * @module website/i18n
 */
import { readFileSync } from 'node:fs';
import { pagePath } from './manifest.mjs';
const icons = JSON.parse(readFileSync(new URL('./marketing-icons.json', import.meta.url), 'utf8'));
const e = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const a = (url, text, attrs = '') => `<a href="${e(url)}"${attrs}>${e(text)}</a>`;
const p = text => `<p>${e(text)}</p>`;
const heading = (label, title, body = '') => `<div class="section-heading"><p class="section-label">${e(label)}</p><h2 class="section-title">${e(title)}</h2>${body ? `<p class="section-copy">${e(body)}</p>` : ''}</div>`;
const block = (body, cls = '', id = '') => `<section class="section ${cls}"${id ? ` id="${id}"` : ''}><div class="container">${body}</div></section>`;
export const socialLinks = c => `<div class="footer-social-group"><a class="footer-social" href="https://www.youtube.com/@WireMagicAI" rel="noopener" aria-label="${e(c.youtube)}">${icons.social[0]}</a><a class="footer-social footer-social--x" href="https://x.com/WireMagic_AI" rel="noopener" aria-label="${e(c.x)}">${icons.social[1]}</a></div>`;

export function renderMarketing(code, route, data, download) {
  const {common:c,home:h,ai:ai,about:about} = data;
  const m=data.marketing;
  const local=(route,text,attrs='')=>a(pagePath(code,route),text,attrs);
  const en=(route,text)=>{
    const [path,fragment]=route.split('#');
    if (path.startsWith('help/')) return a(pagePath(code, path.replace(/\/$/, '')) + (fragment ? '#' + fragment : ''), text);
    return a(`/${path.replace(/\/$/,'')}/${fragment?'#'+fragment:''}`,`${text} (${c.english})`,' hreflang="en"');
  };
  const actions=(secondary=local('pricing',c.plans,' class="button button-secondary"'))=>`<div class="hero-actions">${download(code)}${secondary}</div>`;
  const demo=(cls,id='')=>`<figure class="${cls}"${id ? ` id="${id}"` : ''}><div class="hero-shot-frame"><video width="1600" height="1120" playsinline controls preload="none" poster="/assets/wiremagic-product-poster.jpg" aria-label="${e(c.demo)}"><source src="/assets/wiremagic-product-walkthrough.mp4" type="video/mp4" /></video></div><figcaption><span>${e(c.demo)} ${cls==='home-demo'?a('/assets/wiremagic-product-walkthrough.txt',c.transcript,' hreflang="en"'):''}</span>${cls==='home-demo'?local('ai-wireframe-tool',m.exploreAi):a('/assets/wiremagic-product-walkthrough.txt',c.transcript,' hreflang="en"')}</figcaption></figure>`;
  const features=(items,type)=>`<div class="feature-grid">${items.map(([title,body],i)=>`<article class="feature-card">${icons[type][i]}<h3>${e(title)}</h3><p>${e(body)} ${type==='ai'&&i===3?en('help/ai-and-your-data',m.dataLink):type==='ai'&&i===4?en('help/agent-bridge',m.bridgeLink):''}</p></article>`).join('')}</div>`;
  const faq=(items,guide)=>`<div class="faq-grid">${items.map(([q,answer],i)=>`<article><h3>${e(q)}</h3><p>${e(answer)} ${i===1&&guide?`${en(guide,m.guideLink)} · ${local('pricing',h.closePlans)}`:''}</p></article>`).join('')}</div>`;
  if(route==='ai-wireframe-tool') return `<section class="ai-intro"><div class="container ai-opening"><div class="ai-opening-copy"><p class="section-label">${e(m.aiLabel)}</p><h1>${e(ai.heading)}</h1><p class="ai-lead">${e(ai.intro)}</p>${actions()}<p class="ai-availability">macOS &amp; Windows</p></div>${demo('ai-demo')}</div></section>
    ${block(heading(m.how,m.aiHowTitle,m.aiHowIntro)+features([...ai.steps,...m.aiFeatures],'ai'))}
    ${block(heading(m.compareLabel,m.compareTitle)+`<div class="compare-table-wrap" tabindex="0" role="region" aria-label="${e(m.compareTitle)}"><table class="compare-table"><thead><tr>${m.compareHeaders.map(x=>`<th scope="col">${e(x)}</th>`).join('')}</tr></thead><tbody>${m.compareRows.map(([t,x,y])=>`<tr><th scope="row">${e(t)}</th><td>${e(x)}</td><td>${e(y)}</td></tr>`).join('')}</tbody></table></div>`,'section-white')}
    ${block(`<div class="pricing-faq">${heading(m.faqLabel,m.aiFaqTitle)}${faq(m.aiFaq,'help/ai-basics')}</div>`,'section-alt')}
    <section class="section cta-panel"><div class="container cta-inner"><div><p class="section-label">${e(m.next)}</p><h2>${e(h.closeTitle)}</h2>${p(h.closeIntro)}</div>${download(code)}</div></section>`;
  if(route==='about') return `<section class="page-hero"><div class="page-hero-inner"><p class="section-label">${e(c.about)}</p><h1>${e(about.heading)}</h1>${p(about.intro)}${actions('')}</div></section><section class="section"><div class="content prose">${m.aboutSections.map(([title,...paras],i)=>`<section><h2>${e(title)}</h2>${paras.map((text,j)=>i===1&&j===0?`<p><strong>${e(m.beliefLead)}</strong> ${e(text)}</p>`:p(text)).join('')}</section>`).join('')}<section><h2>${e(m.getTitle)}</h2><p>${e(m.getIntro)} ${local('download',c.download)}</p><p>${e(c.support)} ${a('mailto:support@wiremagic.ai','support@wiremagic.ai')}</p></section></div></section>`;
  if(route==='bmpr-import') return renderBmpr(code, data, download);
  throw new Error(`Unsupported marketing route: ${route}`);
}

/** Shared across all locales, including the English page used for search. */
export function renderBmpr(code, data, download) {
  const { common: c, bmpr: b, marketing: m } = data;
  const asset = name => {
    const version = name.endsWith('.bmpr') || name.startsWith('balsamiq-') ? '' : '?v=20261219';
    return `/assets/bmpr-migration/${name}${version}`;
  };
  const help = pagePath(code, 'help/open-bmpr-files');
  const downloadIcon = '<svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.65"><path d="M10 2v11m-4-4 4 4 4-4M3 14v3h14v-3"/></svg>';
  const files = [
    ['account-settings-migration.bmpr', b.original],
    ['account-settings-imported.wiremagic', b.converted],
    ['account-settings-edited.wiremagic', m.editedFile],
  ];
  const pages = ['team', 'profile', 'notifications'];
  const states = [
    ['balsamiq', m.originalLabel, 'Balsamiq 4.8.6', 4000, 4000],
    ['wiremagic', m.importedLabel, 'WireMagic 1.3.0', 2040, 2108],
    ['edited', m.afterLabel, 'WireMagic 1.3.0', 2040, 2108],
  ];
  const compare = (page, index) => {
    const [name, description] = m.samplePages[index];
    return `<section class="migration-comparison page-${page}" aria-label="${e(name)}">
        <fieldset>
          <legend>${e(name)}</legend>
          ${states.map(([state, label], i) => `<input id="${page}-${state}" class="migration-choice" type="radio" name="stage-${page}"${i === 2 ? ' checked' : ''} /><label for="${page}-${state}">${e(label)}</label>`).join('')}
          <div class="migration-view">
            ${states.map(([state, label, version, width, height]) => {
              const src = asset(`${state}-${page}.png`);
              const alt = `${name} · ${label} · ${version}`;
              return `<figure class="migration-${state}">
                <a class="migration-image" href="${src}" aria-label="${e(m.fullImage.replace('{page}', alt))}">
                  <img src="${src}" width="${width}" height="${height}" loading="lazy" decoding="async" alt="${e(alt)}" />
                </a>
                <figcaption>${e(version)} · ${e(label)} <a href="${src}">${e(m.fullImage.replace('{page}',name))} ↗</a></figcaption>
              </figure>`;
            }).join('\n')}
          </div>
        </fieldset>
        <p class="migration-page-note">${e(description)}</p>
      </section>`;
  };
  const sample = a(asset(files[0][0]), m.sampleDownload, ' class="button button-secondary" download');
  const title = e(b.heading)
    .replace(/BMPR (files|文件|檔案)/, '<span>BMPR $1</span>')
    .replace(/\{([^{}]+)\}/, '<em>$1</em>');
  return `<div class="bmpr-story">
    <section class="bmpr-open">
      <div class="container bmpr-hero">
        <div>
          <span class="bmpr-platform">macOS &nbsp; / &nbsp; Windows</span>
          <h1>${title}</h1>
          <p class="bmpr-kicker">${e(m.bmprKicker)}</p>
          <p class="bmpr-intro">${e(b.intro)}</p>
          <div class="hero-actions">${download(code)}${sample}</div>
        </div>
        <figure class="migration-demo">
          <div class="bmpr-film">
          <video width="1920" height="1080" controls playsinline preload="none" poster="${asset('poster.png')}" aria-label="${e(m.migrationVideo)}" aria-describedby="migration-demo-caption">
            <source src="${asset('migration-demo.mp4')}" type="video/mp4" />
            <track kind="subtitles" src="${asset('migration-demo.en.vtt')}" srclang="en" label="English" />
            <p>${a(asset('migration-demo.mp4'),m.migrationVideo)}</p>
          </video>
          <button type="button" class="bmpr-play" data-bmpr-play aria-label="${e(m.migrationVideo)} · 28 s" hidden></button>
          </div>
          <figcaption id="migration-demo-caption">${e(m.captureNote)} ${a(asset('transcript.txt'),c.transcript,' hreflang="en"')}</figcaption>
        </figure>
      </div>
      <nav class="container migration-jump-links" aria-label="${e(m.onPage)}">
        ${['example','example-files','import-report'].map((id,i)=>a('#'+id,[m.compareAction,m.jump[2],m.jump[3]][i])).join('')}
      </nav>
    </section>
    <section class="container bmpr-steps" id="how-it-works" aria-label="${e(m.bmprHowTitle)}">
      ${b.steps.map(([heading, text], i) => `<article><span aria-hidden="true">0${i+1}</span><div><h2>${e(heading)}</h2><p>${e(text)}</p></div></article>`).join('')}
    </section>
    <section class="migration-case" id="example" aria-labelledby="example-title">
      <div class="container">
        <div class="bmpr-compare-head">
          <div><p class="section-label">${e(m.exampleLabel)}</p><h2 id="example-title">${e(b.exampleTitle)}</h2></div>
          <p>${e(b.example)}</p>
        </div>
        <div class="bmpr-compare">
          <fieldset class="bmpr-pages">
            <legend>${e(m.comparisonTitle)}</legend>
            ${pages.map((id, i) => `<input type="radio" id="show-${id}" name="example-page" class="migration-choice"${i === 0 ? ' checked' : ''} /><label for="show-${id}">${e(m.samplePages[i][0])}</label>`).join('')}
            ${pages.map(compare).join('\n')}
          </fieldset>
          <div class="migration-result">
            <h3>${e(m.nextEditTitle)}</h3>
            <p>${e(m.nextEdit)}</p>
            <div class="migration-downloads" id="example-files">
              <h3>${e(m.filesTitle)}</h3>
              ${files.map(([file, label], i) => `<a href="${asset(file)}" download><span><b>${e(label)}</b><small>${e(m.fileNotes[i])}</small></span>${downloadIcon}</a>`).join('')}
            </div>
            <p class="migration-limits">${e(b.proof).replace(e(m.proofDate),`<time datetime="2026-12-19">${e(m.proofDate)}</time>`)} ${a(help+'#sample-notes',m.testNotes)}</p>
          </div>
        </div>
      </div>
    </section>
    <section class="container bmpr-answers" id="import-report">
      <div>
        <h2>${e(m.reportTitle)}</h2>
        <p>${e(m.reportIntro)}</p>
        ${a(help+'#import-report',m.guideLink)}
      </div>
      <div class="bmpr-faq" id="faq">
        ${m.bmprFaq.map(([q,answer])=>`<details><summary>${e(q)}</summary><p>${e(answer)}</p></details>`).join('')}
        <p class="bmpr-notice">${e(m.bmprEndOfSale)} ${a('/balsamiq-desktop-end-of-sale/',m.bmprEndOfSaleLink, ' hreflang="en"')}</p>
      </div>
    </section>
    <section class="bmpr-close"><div class="container">
      <h2>${e(b.limitsTitle)}</h2>
      <div class="hero-actions">${download(code)}${a(pagePath(code,'pricing'),c.plans,' class="button button-secondary"')}</div>
    </div></section>
  </div>`;
}
