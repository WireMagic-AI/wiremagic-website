/**
 * @file pricing — Translate the published pricing markup without duplicating its layout or hooks.
 * @module website/i18n
 */
import { readFileSync } from 'node:fs';
import { LOCALES, TRANSLATED_ROUTES, pagePath } from './manifest.mjs';

export const pricingCopy = Object.fromEntries(LOCALES.filter(l => l.code !== 'en').map(({ code }) =>
  [code, JSON.parse(readFileSync(new URL(`./pricing-locales/${code}.json`, import.meta.url), 'utf8'))]));
const runtimeFields = Object.freeze({
  monthUnit: [], annualBilling: ['amount'], monthlyBilling: [], classicBilling: [],
  introBilling: ['renewal'], deadline: ['deadline'], introOffer: ['first', 'renewal', 'deadline'],
  plusIntroCta: ['amount'], plusCta: [], addonAnnual: ['plus', 'pro', 'plusMonthly', 'proMonthly'],
  addonMonthly: ['plus', 'pro']
});
export function validatePricingCopy(data, code) {
  const exact = (actual, expected, label) => {
    if (JSON.stringify([...actual].sort()) !== JSON.stringify([...expected].sort())) throw new Error(`Invalid pricing ${label}: ${code}`);
  };
  exact(Object.keys(data), ['metadata', 'messages', 'runtime'], 'sections');
  exact(Object.keys(data.metadata), ['title', 'description', 'checkout'], 'metadata');
  exact(Object.keys(data.runtime), Object.keys(runtimeFields), 'runtime keys');
  for (const section of [data.metadata, data.messages, data.runtime]) {
    for (const value of Object.values(section)) {
      if (typeof value !== 'string' || !value.trim()) throw new Error(`Empty pricing translation: ${code}`);
    }
  }
  for (const [key, expected] of Object.entries(runtimeFields)) {
    const placeholders = [...data.runtime[key].matchAll(/\{([^{}]+)\}/g)].map(m => m[1]);
    exact(placeholders, expected, `placeholder ${key}`);
    if (/[{}]/.test(data.runtime[key].replace(/\{[^{}]+\}/g, ''))) throw new Error(`Malformed pricing placeholder: ${code}/${key}`);
  }
}
for (const [code, data] of Object.entries(pricingCopy)) validatePricingCopy(data, code);
const escape = value => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const decode = value => value.replace(/&(amp|lt|gt|quot|apos|#39|nbsp|mdash|ndash);/g, (_, key) =>
  ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ', mdash: '—', ndash: '–' })[key]);
export const normalizePricingText = value => decode(value).replace(/\s+/g, ' ').trim();
export function renderPricing(code, englishLabel, source = readFileSync(new URL('../../pricing/index.html', import.meta.url), 'utf8')) {
  const data = pricingCopy[code];
  const main = source.match(/<main\b[^>]*data-pricing-page[^>]*>([\s\S]*?)<\/main>/)?.[1];
  if (!main) throw new Error('English pricing main is missing.');
  const translate = raw => {
    const key = normalizePricingText(raw);
    if (!key) return raw;
    if (!Object.hasOwn(data.messages, key) || !data.messages[key].trim()) throw new Error(`Missing pricing translation (${code}): ${key}`);
    return raw.match(/^\s*/)[0] + escape(data.messages[key]) + raw.match(/\s*$/)[0];
  };
  // These pages contain simple static markup. Keep tags intact; translate only
  // text and explicitly named visible attributes. Unknown copy fails the build.
  const translated = main.split(/(<!--[\s\S]*?-->|<[^>]+>)/g).map(part => {
    if (part.startsWith('<!--')) return part;
    if (!part.startsWith('<')) return translate(part);
    return part.replace(/(\s(?:aria-label|data-purchase-label|data-early-access-label))="([^"]*)"/g,
      (_, attr, value) => `${attr}="${translate(value)}"`)
      .replace(/(\s(?:href|src|data-purchase-href|data-early-access-href))="([^"]*)"/g, (_, attr, value) => {
        if (value.startsWith('#')) return `${attr}="${value}"`;
        const url = new URL(decode(value), 'https://wiremagic.ai/pricing/');
        if (url.origin !== 'https://wiremagic.ai') return `${attr}="${value}"`;
        const route = url.pathname.replace(/^\/|\/$/g, '');
        const path = TRANSLATED_ROUTES.includes(route) ? pagePath(code, route) : url.pathname;
        return `${attr}="${escape(path + url.search + url.hash)}"`;
      });
  }).join('');
  return translated.replace(new RegExp(`(<a href="/${code}/help/[^"]*") hreflang="en"`, 'g'), '$1').replace(/<a href="\/refund\/">([^<]+)<\/a>/g,
    (_, label) => `<a href="/refund/" hreflang="en">${label} (${escape(englishLabel)})</a>`)
;
}
