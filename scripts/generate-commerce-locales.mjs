/**
 * @file generate-commerce-locales — Validate commerce dictionaries and emit their public runtime catalog.
 * @module website/scripts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { LOCALES } from './i18n/manifest.mjs';
import { tagline } from './site/home-copy.mjs';
import { copy } from './i18n/render.mjs';
const catalogs = Object.fromEntries(LOCALES.map(({code}) => [code, JSON.parse(readFileSync(new URL(`./i18n/commerce-locales/${code}.json`, import.meta.url), 'utf8'))]));
const keys = Object.keys(catalogs.en).sort();
const placeholders = value => [...value.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
for (const [code, messages] of Object.entries(catalogs)) {
  if (JSON.stringify(Object.keys(messages).sort()) !== JSON.stringify(keys)) throw new Error(`Commerce keys mismatch: ${code}`);
  for (const key of keys) {
    if (typeof messages[key] !== 'string' || !messages[key].trim()) throw new Error(`Empty commerce copy: ${code}/${key}`);
    if (placeholders(key) !== placeholders(messages[key])) throw new Error(`Commerce placeholder mismatch: ${code}/${key}`);
  }
  // Navigation and footer copy share the marketing site's reviewed translations.
  const commonKeys = {
    Home: 'home', Download: 'download', About: 'about', Pricing: 'pricing',
    Help: 'help', Account: 'account', Contact: 'contact', Changelog: 'changelog',
    'AI wireframe tool': 'ai', 'Open BMPR files': 'bmpr',
    'Privacy Policy': 'privacy', Terms: 'terms', 'Refund & Cancellation': 'refund',
    English: 'english', Language: 'language', 'Language homepages': 'languageHomes',
    Primary: 'navigation', 'Open navigation': 'menu', 'Skip to content': 'skip',
    Product: 'product', Resources: 'resources', Company: 'company',
  };
  for (const [key, name] of Object.entries(commonKeys)) messages[key] = copy[code].common[name];
  messages[tagline('en')] = tagline(code);
  messages["© 2026 Yibi AI LLC. All rights reserved."] = `© 2026 Yibi AI LLC. ${copy[code].common.rights}`;
}
// Generated public catalog; compact JSON is intentional. Editable source lives in commerce-locales.
const result = `/**\n * @file commerce-messages — Generated public commerce translations; edit scripts/i18n/commerce-locales.\n * @module website/assets\n */\n(function (global) { global.WireMagicCommerceMessages = ${JSON.stringify(catalogs).replace(/</g, '\\u003c')}; })(typeof window === "undefined" ? globalThis : window);\n`;
const path = new URL('../assets/commerce-messages.js', import.meta.url);
if (process.argv.includes('--check')) {
  if (readFileSync(path, 'utf8') !== result) throw new Error('Commerce catalog is stale. Run npm run i18n.');
} else writeFileSync(path, result);
console.log(`Commerce dictionaries verified: ${LOCALES.length} languages, ${keys.length} keys.`);
