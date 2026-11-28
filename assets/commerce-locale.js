/**
 * @file commerce-locale — Translate controlled commerce copy without changing payment or account state.
 * @module website/assets
 */
(function installCommerceLocale(global) {
  "use strict";
  const catalogs = global.WireMagicCommerceMessages || {};
  function create(locale) {
    const messages = catalogs[locale] || catalogs.en || {};
    function text(key, values = {}) {
      const translated = Object.hasOwn(messages, key) ? messages[key] : key;
      return translated.replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match);
    }
    function quote(source) {
      const result = { ...source };
      for (const key of ["name", "tagline", "billing", "renewal", "offerCopy"]) result[key] = text(source[key]);
      result.points = source.points.map(point => text(point));
      return result;
    }
    return { text, quote };
  }
  const language = global.WireMagicSiteLanguage;
  const locale = language?.locale || "en";
  global.WireMagicCommerceLocale = { create, ...create(locale) };
  if (!global.document || !language?.commerce) return;
  const { text } = global.WireMagicCommerceLocale;
  const document = global.document;
  const translateStatic = node => {
    if (node.nodeType === 3) {
      const key = node.textContent.replace(/\s+/g, " ").trim();
      if (key) node.textContent = node.textContent.match(/^\s*/)[0] + text(key) + node.textContent.match(/\s*$/)[0];
      return;
    }
    if (node.nodeType !== 1 || ["SCRIPT", "STYLE", "SVG"].includes(node.tagName) || node.classList.contains("language-menu")) return;
    for (const attr of ["aria-label", "placeholder", "title", "alt"]) {
      if (node.hasAttribute(attr)) node.setAttribute(attr, text(node.getAttribute(attr)));
    }
    [...node.childNodes].forEach(translateStatic);
  };
  translateStatic(document.body);
  document.title = text(document.title);
  // Rebuild only the selector contents; no user identifiers enter language links or storage.
  const menu = document.querySelector(".language-menu");
  const summary = menu?.querySelector("summary");
  const options = menu?.querySelector(".language-options");
  const names = { en: "English", "zh-CN": "简体中文", "zh-TW": "繁體中文", ja: "日本語", de: "Deutsch", fr: "Français", es: "Español", "pt-BR": "Português (Brasil)" };
  if (summary && options) {
    summary.setAttribute("aria-label", text("Language"));
    summary.querySelector("span").textContent = names[locale];
    options.setAttribute("aria-label", text("Language"));
    options.replaceChildren(...language.locales.map(code => {
      const button = document.createElement("button");
      button.type = "button";
      button.lang = code;
      button.textContent = names[code];
      if (code === locale) button.setAttribute("aria-current", "true");
      button.addEventListener("click", () => global.location.assign(language.switchUrl(global.location.href, code)));
      return button;
    }));
  }
  if (locale !== "en") {
    document.querySelectorAll('a[href]').forEach(anchor => {
      const path = new URL(anchor.href, global.location.href).pathname;
      if (["/terms/", "/refund/", "/privacy/"].includes(path)) {
        anchor.hreflang = "en";
        anchor.append(document.createTextNode(` (${text("English")})`));
      }
    });
  }
})(typeof window === "undefined" ? globalThis : window);
