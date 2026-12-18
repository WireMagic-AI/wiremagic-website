/**
 * @file help — Shared help structure, bounded inline links and eight-language rendering.
 * @module website/i18n
 */
import { readFileSync } from 'node:fs';
import { LOCALES, HELP_ROUTES, pagePath } from './manifest.mjs';
import { copy, escapeHtml as e, alternateLinks, localizedHeader, localizedFooter } from './render.mjs';
import { buildHeader } from '../sync-headers.mjs';
import { buildFooter } from '../sync-footers.mjs';

export const helpCopy = Object.fromEntries(LOCALES.map(({code}) => [code,
  JSON.parse(readFileSync(new URL(`./help-locales/${code}.json`, import.meta.url), 'utf8'))]));
export const HELP_GROUPS = [
  ['start', ['install-and-update', 'open-bmpr-files']],
  ['ai', ['ai-basics', 'ai-and-your-data']],
  ['account', ['purchase-and-account', 'plans-and-view-only']],
  ['more', ['share-preview-links', 'agent-bridge']],
];
// Section IDs remain stable across languages and existing inbound links.
export const HELP_SECTIONS = {
  'install-and-update': [
    ['choose','chooseTitle',['p','choose']], ['install','installTitle',['ul','mac','windows'],['p','signed']],
    ['first-project','firstTitle',['p','first'],['p','firstLimits']], ['update','updateTitle',['p','appUpdate'],['p','update'],['p','oldMac']], ['language','languageTitle',['p','language']],
  ],
  'purchase-and-account': [
    ['buy','buyTitle',['ol','buy1','buy2','buy3']], ['activate','activateTitle',['ol','activate1','activate2']],
    ['missing-plan','missingTitle',['ol','missing1','missing2']], ['billing','billingTitle',['p','billing'],['p','signout']], ['devices','devicesTitle',['p','devices']],
  ],
  'ai-basics': [
    ['first-draft','startTitle',['ol','start1','start2','start3']], ['revisions','reviseTitle',['p','revise']],
    ['references','referencesTitle',['p','references'],['p','scope']], ['multi-page','pageTitle',['p','page']],
    ['plans','plansTitle',['p','plans'],['p','offline']], ['credits','creditsTitle',['ul','credits1','credits2','credits3'],['p','empty']],
  ],
  'open-bmpr-files': [
    ['preview','previewTitle',['ol','preview1','preview2','preview3']], ['import-report','reportTitle',['p','report'],['table','pages','controls','symbols','alternates','assets','unsupported']],
    ['convert','convertTitle',['p','convert']], ['limits','limitsTitle',['ul','limits1','limits2']], ['sample-notes','sampleTitle',['p','sample'],['p','sampleLimit'],['p','sampleEdit']],
  ],
  'plans-and-view-only': [
    ['plans','plansTitle',['p','plans']], ['free','freeTitle',['ul','free1','free2','free3']], ['subscription-ends','expiryTitle',['p','expiry'],['p','paid']],
    ['view-only','viewTitle',['p','view']], ['offline','offlineTitle',['p','offline'],['p','devices']],
  ],
  'ai-and-your-data': [
    ['request','sentTitle',['ul','sent1','sent2','sent3']], ['local-files','localTitle',['ul','local1','local2','local3']], ['processing','processTitle',['p','process']],
    ['controls','boundaryTitle',['ul','boundary1','boundary2','boundary3','boundary4']],
  ],
  'share-preview-links': [
    ['contents','contentsTitle',['ul','contents1','contents2','contents3'],['p','scope']], ['limits','limitsTitle',['p','limits']],
    ['protection','passwordTitle',['ul','password1','password2','password3']], ['manage','manageTitle',['ol','manage1','manage2','manage3']], ['publish','notesTitle',['p','notes']],
  ],
  'agent-bridge': [
    ['connect','connectTitle',['ol','connect1','connect2','connect3','connect4']], ['capabilities','capabilitiesTitle',['p','capabilities'],['ul','limits1','limits2']],
    ['security','securityTitle',['ul','security1','security2']], ['troubleshooting','troubleTitle',['ul','trouble1','trouble2','trouble3','trouble4'],['p','beta']],
  ],
};
const RELATED = {
  'install-and-update':['aiGuide','bmpr','purchase'], 'purchase-and-account':['plans','pricing','refund'],
  'ai-basics':['data','aiOverview','plans'], 'open-bmpr-files':['alternative','bmprOverview','plans'],
  'plans-and-view-only':['purchase','pricing','refund'], 'ai-and-your-data':['aiGuide','sharing','bridge','privacy'],
  'share-preview-links':['plans','pricing'], 'agent-bridge':['aiGuide','aiOverview','data'],
};
const keys = object => Object.keys(object).sort().join('|');
const tokens = text => [...text.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort().join('|');
export function validateHelpCopy(data, code) {
  const english = helpCopy.en;
  if (keys(data) !== keys(english)) throw new Error(`Help pages differ: ${code}`);
  for (const [page, strings] of Object.entries(english)) {
    if (keys(data[page]) !== keys(strings)) throw new Error(`Help keys differ: ${code}/${page}`);
    for (const [key, original] of Object.entries(strings)) {
      const text = data[page][key];
      if (typeof text !== 'string' || !text.trim() || /[<>]/.test(text)) throw new Error(`Invalid help copy: ${code}/${page}/${key}`);
      if (tokens(text) !== tokens(original)) throw new Error(`Help links differ: ${code}/${page}/${key}`);
    }
  }
}
for (const [code,data] of Object.entries(helpCopy)) validateHelpCopy(data,code);

export function renderHelp(code, route) {
  if (!HELP_ROUTES.includes(route)) throw new Error(`Unknown help route: ${route}`);
  const data = helpCopy[code], c=data.common, shared=copy[code].common;
  const slug=route==='help' ? null : route.slice(5), page=slug ? data[slug] : c;
  const a=(href,label,attrs='')=>`<a href="${e(href)}"${attrs}>${e(label)}</a>`;
  const local=(path,label)=>a(pagePath(code,path),label);
  const article=(slug)=>local('help/'+slug,data[slug].title);
  const english=(path,label)=>a('/'+path+'/',label+(code==='en'?'':` (${shared.english})`),code==='en'?'':' hreflang="en"');
  const links={
    support:a('mailto:support@wiremagic.ai','support@wiremagic.ai'),download:local('download',c.download),pricing:local('pricing',c.pricing),
    accountLink:a('/account/'+(code==='en'?'':`?lang=${code}`),c.accountLink),privacy:english('privacy',c.privacy),refund:english('refund',c.refund),changelog:english('changelog',c.changelog),
    bmpr:article('open-bmpr-files'),aiGuide:article('ai-basics'),plans:article('plans-and-view-only'),purchase:article('purchase-and-account'),
    data:article('ai-and-your-data'),sharing:article('share-preview-links'),bridge:article('agent-bridge'),
    bmprExample:a(pagePath(code,'bmpr-import')+'#example',c.bmprExample),sampleNotes:a('/assets/bmpr-migration/README.txt?v=20261219',c.sampleNotes+(code==='en'?'':` (${shared.english})`),code==='en'?'':' hreflang="en"'),
    aiOverview:local('ai-wireframe-tool',c.aiOverview),bmprOverview:local('bmpr-import',c.bmprOverview),alternative:english('balsamiq-desktop-replacement',c.alternative),
  };
  const rich=text=>e(text).replace(/\{(\w+)\}/g,(_,key)=>{if(!links[key])throw new Error(`Unknown help link: ${key}`);return links[key];});
  const nav=()=>`${a(pagePath(code,'help'),shared.help,slug?'':' aria-current="page"')}${HELP_GROUPS.map(([group,slugs])=>`<nav class="docs-nav-group" aria-label="${e(c[group])}"><h2>${e(c[group])}</h2><ul>${slugs.map(s=>`<li>${a(pagePath(code,'help/'+s),data[s].title,s===slug?' aria-current="page"':'')}</li>`).join('')}</ul></nav>`).join('')}`;
  const content=slug ? `<nav class="help-on-page" aria-label="${e(c.onPage)}"><p>${e(c.onPage)}</p><ul>${HELP_SECTIONS[slug].map(([id,title])=>`<li>${a('#'+id,page[title])}</li>`).join('')}</ul></nav><div class="prose">${HELP_SECTIONS[slug].map(([id,title,...blocks])=>`<section id="${id}"><h2>${e(page[title])}</h2>${blocks.map(([type,...fields])=>{
    if(type==='p')return `<p>${rich(page[fields[0]])}</p>`;
    if(type==='table')return `<div class="help-table" role="region" tabindex="0" aria-label="${e(page[title])}"><table><thead><tr><th scope="col">${e(page.reportColumn)}</th><th scope="col">${e(page.meaningColumn)}</th></tr></thead><tbody>${fields.map(key=>`<tr><th scope="row">${e(page[key+'Label'])}</th><td>${rich(page[key+'Value'])}</td></tr>`).join('')}</tbody></table></div>`;
    return `<${type}>${fields.map(key=>`<li>${rich(page[key])}</li>`).join('')}</${type}>`;
  }).join('')}</section>`).join('')}<section class="help-related"><h2>${e(c.related)}</h2><ul>${RELATED[slug].map(key=>`<li>${links[key]}</li>`).join('')}</ul></section></div>`
  : `<div class="docs-toc">${HELP_GROUPS.map(([group,slugs])=>`<section><h2>${e(c[group])}</h2><ul>${slugs.map(s=>`<li>${article(s)}<p>${e(data[s].description)}</p></li>`).join('')}</ul></section>`).join('')}</div>`;
  const practice=slug==='open-bmpr-files'
    ? `<div class="hero-actions">${a(pagePath(code,'download'),c.download,' class="button button-primary" data-purchase-cta')}${a('/assets/bmpr-migration/account-settings-migration.bmpr',page.sampleDownload,' class="button button-secondary" download')}</div><p class="docs-lead">${e(page.samplePractice)}</p>`
    : '';
  const body=`<main id="main" class="help-page"><div class="container docs-layout"><aside class="docs-sidebar" aria-label="${e(c.topics)}">${nav()}</aside><details class="help-mobile-topics"><summary>${e(c.browse)}</summary><div>${nav()}</div></details><article class="docs-article"><h1>${e(page.title)}</h1><p class="docs-lead">${e(slug?page.lead:c.intro)}</p>${practice}${content}<p class="help-support">${rich(c.support)}</p></article></div></main>`;
  const url='https://wiremagic.ai'+pagePath(code,route),description=slug?page.description:c.intro,title=slug?`${page.title} — ${c.title}`:c.title;
  const graph=[{'@type':'WebPage','@id':url+'#page',url,name:page.title,description,inLanguage:code},
    {'@type':'BreadcrumbList',itemListElement:[{ '@type':'ListItem',position:1,name:shared.home,item:'https://wiremagic.ai'+pagePath(code)},{'@type':'ListItem',position:2,name:shared.help,item:'https://wiremagic.ai'+pagePath(code,'help')},...(slug?[{'@type':'ListItem',position:3,name:page.title,item:url}]:[])]}];
  return `<!doctype html>
<!-- Generated by npm run i18n. Edit scripts/i18n/help-locales and help.mjs. -->
<html lang="${code}"><head>
<meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${e(title)}</title><meta name="description" content="${e(description)}" /><meta name="author" content="Yibi AI LLC" />
<link rel="canonical" href="${url}" />${alternateLinks(route)}
<link rel="icon" href="/assets/search-favicon-96.png" type="image/png" sizes="96x96" /><link rel="icon" href="/assets/search-favicon.svg" type="image/svg+xml" sizes="any" /><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" sizes="180x180" />
<meta property="og:type" content="website" /><meta property="og:site_name" content="WireMagic" /><meta property="og:title" content="${e(title)}" /><meta property="og:description" content="${e(description)}" /><meta property="og:url" content="${url}" /><meta property="og:locale" content="${LOCALES.find(l=>l.code===code).og}" /><meta property="og:image" content="https://wiremagic.ai/assets/social-preview.png?v=20260807" />
<meta name="twitter:card" content="summary_large_image" /><meta name="twitter:site" content="@WireMagic_AI" /><meta name="twitter:title" content="${e(title)}" /><meta name="twitter:description" content="${e(description)}" /><meta name="twitter:image" content="https://wiremagic.ai/assets/social-preview.png?v=20260807" />
<link rel="stylesheet" href="/assets/styles.css?v=20261120a" /><link rel="stylesheet" href="/assets/brand-refresh.css?v=20261124a" /><link rel="stylesheet" href="/assets/help.css?v=20261013a" />
<script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org','@graph':graph}).replace(/</g,'\\u003c')}</script>
</head><body${code==='en'?'':' class="localized-page"'}><a class="skip-link" href="#main">${e(shared.skip)}</a>
${code==='en'?buildHeader(route):localizedHeader(code,route)}
${body}
${code==='en'?buildFooter('../'.repeat(route.split('/').length)):localizedFooter(code)}
<script src="/assets/site-language.js?v=20261013b"></script><script src="/assets/site-config.js"></script><script src="/assets/analytics.js?v=20261120a"></script><script src="/assets/purchase-pricing.js"></script><script src="/assets/site.js?v=20261013m"></script>
</body></html>
`;
}
