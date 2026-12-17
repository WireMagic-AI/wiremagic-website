/**
 * @file pricing-locale — Localized pricing-page display from canonical selections and quotes.
 * @module website/assets
 *
 * Owns wording only. purchase-pricing owns prices and offers; site.js owns links.
 */
(function installPricingLocale(global) {
  "use strict";
  global.WireMagicPricingLocale = {
    create(messages) {
      return {
        describe(selection, quote) {
          if (!selection.interval) return quote;
          const annual = selection.interval === "annual";
          return {
            ...quote,
            cardUnit: annual ? messages.yearUnit : messages.monthUnit,
            cardBilling: annual ? messages.annualBilling : messages.monthlyBilling
          };
        }
      };
    }
  };
})(typeof window === "undefined" ? globalThis : window);
