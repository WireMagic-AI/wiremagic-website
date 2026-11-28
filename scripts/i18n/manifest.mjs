/**
 * @file manifest — Published website language and translated route inventory.
 * @module website/i18n
 */
export const LOCALES = Object.freeze([
  { code: 'en', name: 'English', og: 'en_US' },
  { code: 'zh-CN', name: '简体中文', og: 'zh_CN' },
  { code: 'zh-TW', name: '繁體中文', og: 'zh_TW' },
  { code: 'ja', name: '日本語', og: 'ja_JP' },
  { code: 'de', name: 'Deutsch', og: 'de_DE' },
  { code: 'fr', name: 'Français', og: 'fr_FR' },
  { code: 'es', name: 'Español', og: 'es_ES' },
  { code: 'pt-BR', name: 'Português (Brasil)', og: 'pt_BR' },
]);
// All languages keep the same primary destinations and order.
export const PRIMARY_NAV = Object.freeze([
  ['home', ''], ['gallery', 'gallery'], ['pricing', 'pricing'], ['help', 'help'], ['about', 'about'], ['account', 'account'],
]);
export const ROUTES = Object.freeze(['', 'download', 'ai-wireframe-tool', 'bmpr-import', 'about', 'pricing']);
export const HELP_ROUTES = Object.freeze(['help', 'help/install-and-update', 'help/purchase-and-account', 'help/ai-basics', 'help/open-bmpr-files', 'help/plans-and-view-only', 'help/ai-and-your-data', 'help/share-preview-links', 'help/agent-bridge']);
export const TRANSLATED_ROUTES = Object.freeze([...ROUTES, ...HELP_ROUTES]);
export const LOCALIZED_PATHS = Object.freeze(LOCALES.filter(l => l.code !== 'en').flatMap(l =>
  TRANSLATED_ROUTES.map(route => `${l.code}/${route ? `${route}/` : ''}index.html`)));
export function pagePath(code, route = '') {
  return `/${code === 'en' ? '' : `${code}/`}${route ? `${route}/` : ''}`;
}
export function localizedPage(pageDir) {
  const [code, ...parts] = pageDir.split('/');
  const route = parts.join('/');
  return LOCALES.some(l => l.code === code && code !== 'en') && TRANSLATED_ROUTES.includes(route)
    ? { code, route } : null;
}
