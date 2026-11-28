/**
 * @file site-language — Carry a bounded website language across marketing and commerce navigation.
 * @module website/assets
 */
(function installSiteLanguage(global) {
  "use strict";
  const locales = ["en", "zh-CN", "zh-TW", "ja", "de", "fr", "es", "pt-BR"];
  const commercePaths = ["/purchase/", "/account/", "/billing/success/", "/billing/cancel/"];
  const marketingPaths = ["/", "/pricing/", "/download/", "/about/", "/ai-wireframe-tool/", "/bmpr-import/"];
  const helpPaths = ["/help/", "/help/install-and-update/", "/help/purchase-and-account/", "/help/ai-basics/", "/help/open-bmpr-files/", "/help/plans-and-view-only/", "/help/ai-and-your-data/", "/help/share-preview-links/", "/help/agent-bridge/"];
  const storageKey = "wiremagic.site.language";
  const valid = value => locales.includes(value);
  function resolve(location, storage) {
    const commerce = commercePaths.includes(location.pathname);
    const query = new URLSearchParams(location.search).getAll("lang");
    let locale = "en";
    let remember = true;
    if (!commerce) {
      const prefix = location.pathname.split("/")[1];
      locale = valid(prefix) ? prefix : "en";
    } else if (query.length) {
      if (query.length === 1 && valid(query[0])) locale = query[0];
      else remember = false;
    } else {
      try { const saved = storage?.getItem(storageKey); if (valid(saved)) locale = saved; } catch { /* Storage is optional. */ }
    }
    if (remember) { try { storage?.setItem(storageKey, locale); } catch { /* Language never blocks checkout. */ } }
    return { locale, commerce };
  }
  function href(value, locale, base, localizeMarketing = false) {
    if (value.startsWith("#")) return value;
    const url = new URL(value, base);
    if (url.origin !== new URL(base).origin || !valid(locale)) return value;
    if (commercePaths.includes(url.pathname)) url.searchParams.set("lang", locale);
    else if (localizeMarketing && (marketingPaths.includes(url.pathname) || helpPaths.includes(url.pathname))) {
      url.pathname = locale === "en" ? url.pathname : `/${locale}${url.pathname}`;
    } else return value;
    return url.pathname + url.search + url.hash;
  }
  function switchUrl(value, locale) {
    if (!valid(locale)) return value;
    const url = new URL(value);
    url.searchParams.set("lang", locale);
    return url.toString();
  }
  global.WireMagicSiteLanguage = { locales, commercePaths, storageKey, resolve, href, switchUrl };
  if (!global.document || !global.location) return;
  let storage;
  try { storage = global.localStorage; } catch { /* Optional preference. */ }
  const state = resolve(global.location, storage);
  Object.assign(global.WireMagicSiteLanguage, state);
  if (state.commerce) global.document.documentElement.lang = state.locale;
  // Only existing anchor destinations are decorated; current-page query data is never copied.
  global.document.querySelectorAll("a[href]").forEach(anchor => {
    if (anchor.closest(".language-menu")) return;
    const value = anchor.getAttribute("href");
    anchor.setAttribute("href", href(value, state.locale, global.location.href, state.commerce));
    if (new URL(anchor.href, global.location.href).pathname === "/account/") anchor.removeAttribute("hreflang");
  });
})(typeof window === "undefined" ? globalThis : window);
