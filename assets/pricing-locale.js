/**
 * @file pricing-locale — Localized pricing-page display from canonical selections and quotes.
 * @module website/assets
 *
 * Owns wording only. purchase-pricing owns prices and offers; site.js owns links.
 */
(function installPricingLocale(global) {
  "use strict";
  global.WireMagicPricingLocale = {
    create(locale, messages) {
      const text = (key, values = {}) => messages[key].replace(/\{(\w+)\}/g, (_, name) => {
        if (!(name in values)) throw new Error(`Missing pricing display value: ${name}`);
        return values[name];
      });
      const dollars = cents => `USD $${Number.isInteger(cents / 100) ? cents / 100 : (cents / 100).toFixed(2)}`;
      const deadline = cutoff => new Intl.DateTimeFormat(locale, {
        year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit",
        hourCycle: "h23", timeZone: "UTC"
      }).format(new Date(cutoff)) + " UTC";
      return {
        describe(selection, quote, cutoff) {
          const classic = selection.plan === "classic";
          const intro = selection.offer === "plus_intro";
          return {
            ...quote,
            cardUnit: classic || intro ? "" : text("monthUnit"),
            cardBilling: classic ? text("classicBilling") : intro ? text("introBilling", { renewal: dollars(quote.unitAmount) }) :
              selection.interval === "annual" ? text("annualBilling", { amount: quote.price }) : text("monthlyBilling"),
            offerSummary: selection.offer === "classic_launch" ? text("deadline", { deadline: deadline(cutoff) }) : "",
            offerCopy: intro ? text("introOffer", { first: quote.price, renewal: dollars(quote.unitAmount), deadline: deadline(cutoff) }) : ""
          };
        },
        plusLabel(selection, quote) {
          return selection.offer === "plus_intro" ? text("plusIntroCta", { amount: quote.price }) : text("plusCta");
        },
        addonCopy(interval, plus, pro) {
          return text(interval === "annual" ? "addonAnnual" : "addonMonthly", {
            plus: plus.price, pro: pro.price, plusMonthly: plus.cardPrice, proMonthly: pro.cardPrice
          });
        }
      };
    }
  };
})(typeof window === "undefined" ? globalThis : window);
