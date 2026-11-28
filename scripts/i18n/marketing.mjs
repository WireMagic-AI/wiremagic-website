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
  const {common:c,home:h,ai:ai,bmpr:b,about:about} = data;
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
  const migrationAsset = name=>`/assets/bmpr-migration/${name}`;
  const migrationImage=(name,alt)=>`<a class="migration-image" href="${migrationAsset(name)}" aria-label="${e(m.fullImage.replace('{page}',alt))}"><img src="${migrationAsset(name)}" width="${name.startsWith('balsamiq')?'4000':'4080'}" height="${name.startsWith('balsamiq')?'4000':'4080'}" loading="lazy" alt="${e(alt)}" /></a>`;
  if(route==='bmpr-import') return `<section class="hero seo-hero"><div class="hero-media" aria-hidden="true"><img src="/assets/product-screenshot.png" alt="" /></div><div class="hero-inner"><div class="hero-copy-wrap"><p class="eyebrow">${e(c.bmpr)}</p><h1>${e(b.heading)}</h1><p class="hero-kicker">${e(m.bmprKicker)}</p><p class="hero-copy">${e(b.intro)}</p>${actions(a('#example',h.evidence,' class="button button-secondary"'))}</div></div></section>
    <nav class="section section-tight section-white" aria-label="${e(m.onPage)}"><div class="container migration-jump-links">${['how-it-works','example','example-files','import-report'].map((id,i)=>a('#'+id,m.jump[i])).join('')}</div></nav>
    ${block(heading(m.how,m.bmprHowTitle)+features(b.steps,'bmpr'),'','how-it-works')}
    <section class="section section-white migration-case" id="example" aria-labelledby="example-title"><div class="container"><div class="section-heading"><p class="section-label">${e(m.exampleLabel)}</p><h2 class="section-title" id="example-title">${e(b.exampleTitle)}</h2><p class="section-copy">${e(b.example)}</p></div>
    <figure class="migration-demo"><video width="1920" height="1080" controls playsinline preload="none" poster="${migrationAsset('poster.png')}" aria-label="${e(m.migrationVideo)}" aria-describedby="migration-demo-caption"><source src="${migrationAsset('migration-demo.mp4')}" type="video/mp4" /><track kind="subtitles" src="${migrationAsset('migration-demo.en.vtt')}" srclang="en" label="English" default /><p>${a(migrationAsset('migration-demo.mp4'),m.migrationVideo)}</p></video><figcaption id="migration-demo-caption">${e(m.captureNote)} ${a(migrationAsset('transcript.txt'),c.transcript,' hreflang="en"')}</figcaption></figure>
    <div class="migration-comparisons" aria-label="${e(m.comparisonTitle)}"><h3>${e(m.comparisonTitle)}</h3><p class="migration-note">${e(m.comparisonNote)}</p>${['team','profile','notifications'].map((name,i)=>`<details class="migration-comparison"${i===0?' open':''}><summary>${e(m.samplePages[i][0])}<span>${e(m.compareImages)}</span></summary><p class="migration-page-note">${e(m.samplePages[i][1])}</p><div class="migration-pair"><figure><figcaption>Balsamiq 4.8.6 · ${e(m.originalLabel)}</figcaption>${migrationImage('balsamiq-'+name+'.png',m.samplePages[i][0]+' · '+m.originalLabel)}</figure><figure><figcaption>WireMagic 1.0.2 · ${e(m.importedLabel)}</figcaption>${migrationImage('wiremagic-'+name+'.png',m.samplePages[i][0]+' · '+m.importedLabel)}</figure></div></details>`).join('')}</div>
    <div class="migration-result"><h3>${e(m.nextEditTitle)}</h3>${p(m.nextEdit)}</div><div class="migration-downloads" id="example-files"><h3>${e(m.filesTitle)}</h3><ul>${[['account-settings-migration.bmpr',b.original],['account-settings-imported.wiremagic',b.converted],['account-settings-edited.wiremagic',m.editedFile]].map(([file,title],i)=>`<li>${a(migrationAsset(file),title,' download')}<span>${e(m.fileNotes[i])}</span></li>`).join('')}</ul></div><p class="migration-note migration-limits">${e(b.proof).replace(e(m.proofDate),`<time datetime="2026-09-20">${e(m.proofDate)}</time>`)} ${en('help/open-bmpr-files/#sample-notes',m.testNotes)}</p></div></section>
    ${block(heading(m.jump[3],m.reportTitle,m.reportIntro)+en('help/open-bmpr-files/#import-report',m.guideLink),'section-alt','import-report')}
    <section class="section section-white"><div class="container visual-layout"><div class="section-heading"><p class="section-label">${e(m.safetyLabel)}</p><h2 class="section-title">${e(m.safetyTitle)}</h2><ul class="check-list">${m.safety.map(x=>`<li>${e(x)}</li>`).join('')}</ul></div><figure class="product-frame">${migrationImage('wiremagic-team.png',b.image)}<figcaption>${e(b.image)}</figcaption></figure></div></section>
    ${block(`<div class="pricing-faq">${heading(m.faqLabel,m.bmprFaqTitle)}${faq(m.bmprFaq,'help/open-bmpr-files')}</div>`,'section-alt')}
    ${block(heading(m.next,b.limitsTitle,m.bmprClose)+actions(),'section-white')}`;
  throw new Error(`Unsupported marketing route: ${route}`);
}
