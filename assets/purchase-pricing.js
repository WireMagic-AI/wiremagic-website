/**
 * @file purchase-pricing — Public acquisition prices, selections, and frozen checkout validation.
 * @module website/assets
 *
 * Owns display amounts and consumer validation. The billing server owns eligibility,
 * actual charges, checkout expiry, and payment state; browser time never expires a bound order.
 */

(function installPurchasePricing(global) {
  "use strict";

  const catalog = "2026-09-20.v1";
  const disclosure = "2026-09-20.v2";
  const signatureCatalog = "2026-12-15.signature.v1";
  const signatureDisclosure = "2026-12-15.signature.v1";
  const campaignEndsAt = "2027-01-01T00:00:00.000Z";
  const campaignEndMs = Date.parse(campaignEndsAt);
  const selectionKeys = ["plan", "interval", "subscriptionKind", "offer", "catalog"];
  const queryKeys = ["plan", "interval", "subscriptionKind", "offer"];
  const currentKeys = [
    "ok", "purchaseIntentId", "status", "plan", "interval", "checkoutSessionId",
    "updatedAt", "expiresAt", "subscriptionKind", "pricing"
  ];
  const pricingKeys = [
    "catalog", "offer", "currency", "unitAmount", "amountOff", "firstChargeAmount", "expiresAt"
  ];
  const statuses = [
    "email_pending", "ready_for_checkout", "checkout_created", "processing",
    "active", "failed", "expired", "canceled", "refunded"
  ];
  const amounts = Object.freeze({
    plus: Object.freeze({
      standard: Object.freeze({ monthly: 900, annual: 9000 }),
      classic_addon: Object.freeze({ monthly: 600, annual: 6000 })
    }),
    studio: Object.freeze({
      standard: Object.freeze({ monthly: 1900, annual: 19000 }),
      classic_addon: Object.freeze({ monthly: 1400, annual: 14000 })
    })
  });

  function invalid(code = "billing_price_confirmation_required") {
    const error = new Error(code);
    error.code = code;
    return error;
  }

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function hasExactKeys(value, keys) {
    return isRecord(value) && Object.keys(value).length === keys.length &&
      keys.every((key) => Object.hasOwn(value, key));
  }

  function makeSelection(input = {}, nowMs = Date.now(), allowExpired = false) {
    if (!isRecord(input) || !Number.isFinite(nowMs) || typeof allowExpired !== "boolean" ||
        Object.keys(input).some((key) => !selectionKeys.includes(key))) throw invalid();
    const requestedPlan = input.plan === undefined ? "plus" : input.plan;
    const signature = requestedPlan === "signature" || input.catalog === signatureCatalog;
    const plan = requestedPlan === "signature" ? "classic" : requestedPlan === "pro" ? "studio" : requestedPlan;
    const selectedCatalog = signature ? signatureCatalog : catalog;
    if ((input.catalog !== undefined && input.catalog !== selectedCatalog) ||
        (signature && plan !== "classic")) throw invalid();
    if (!["classic", "plus", "studio"].includes(plan)) throw invalid();

    let interval = null;
    let subscriptionKind = null;
    if (plan === "classic") {
      if ((input.interval !== undefined && input.interval !== null) ||
          (input.subscriptionKind !== undefined && input.subscriptionKind !== null)) throw invalid();
    } else {
      interval = input.interval === undefined ? "monthly" : input.interval;
      subscriptionKind = input.subscriptionKind === undefined ? "standard" : input.subscriptionKind;
      if (!["monthly", "annual"].includes(interval) ||
          !["standard", "classic_addon"].includes(subscriptionKind)) throw invalid();
    }

    const campaignOpen = nowMs < campaignEndMs;
    let offer = input.offer;
    if (offer === undefined) {
      offer = !signature && campaignOpen && plan === "classic" ? "classic_launch" : "standard";
    }
    if (!["standard", "plus_intro", "classic_launch"].includes(offer)) throw invalid();
    if (offer === "classic_launch" && (signature || plan !== "classic")) throw invalid();
    if (offer === "plus_intro" &&
        (plan !== "plus" || interval !== "monthly" || subscriptionKind !== "standard")) throw invalid();
    // Only a previously confirmed checkout can retain the introductory amount.
    if (!allowExpired && (offer === "plus_intro" || (offer === "classic_launch" && !campaignOpen))) {
      throw invalid(offer === "plus_intro" ? "billing_offer_expired" : "billing_price_confirmation_required");
    }
    return Object.freeze({ plan, interval, subscriptionKind, offer, catalog: selectedCatalog });
  }

  function fromSearch(search, nowMs = Date.now()) {
    if (typeof search !== "string") throw invalid();
    const params = new URLSearchParams(search);
    const input = {};
    queryKeys.forEach((key) => {
      const values = params.getAll(key);
      if (values.length > 1) throw invalid();
      if (values.length === 1) input[key] = values[0];
    });
    // Legacy links cannot consent to a new price. Only the explicit Signature URL
    // opens a new one-time purchase. A frozen old order is still readable.
    if (params.has("catalog")) throw invalid();
    const selection = makeSelection(input, nowMs);
    if ((selection.plan === "classic" && input.plan !== "signature") || selection.subscriptionKind === "classic_addon") throw invalid();
    return selection;
  }

  function selectionAmounts(selection) {
    const unitAmount = selection.catalog === signatureCatalog ? 4900 : selection.plan === "classic" ? 12900 :
      amounts[selection.plan][selection.subscriptionKind][selection.interval];
    const amountOff = selection.offer === "classic_launch" ? 5000 :
      selection.offer === "plus_intro" ? 600 : 0;
    return { unitAmount, amountOff, firstChargeAmount: unitAmount - amountOff };
  }

  function isIsoDate(value) {
    if (typeof value !== "string") return false;
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?Z$/u.exec(value);
    if (!match) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.getUTCFullYear() === Number(match[1]) &&
      date.getUTCMonth() + 1 === Number(match[2]) && date.getUTCDate() === Number(match[3]) &&
      date.getUTCHours() === Number(match[4]) && date.getUTCMinutes() === Number(match[5]) &&
      date.getUTCSeconds() === Number(match[6] || 0);
  }

  function validateFrozenPricing(selection, pricing) {
    if (!hasExactKeys(pricing, pricingKeys) || pricing.catalog !== selection.catalog ||
        pricing.offer !== selection.offer || pricing.currency !== "usd" || !isIsoDate(pricing.expiresAt)) {
      throw invalid("billing_current_status_invalid");
    }
    const expected = selectionAmounts(selection);
    for (const key of ["unitAmount", "amountOff", "firstChargeAmount"]) {
      if (!Number.isSafeInteger(pricing[key]) || pricing[key] !== expected[key]) {
        throw invalid("billing_current_status_invalid");
      }
    }
    if (pricing.unitAmount - pricing.amountOff !== pricing.firstChargeAmount) {
      throw invalid("billing_current_status_invalid");
    }
    return Object.freeze({ ...pricing });
  }

  function dollars(cents) {
    return `USD $${Number.isInteger(cents / 100) ? cents / 100 : (cents / 100).toFixed(2)}`;
  }

  function describe(input, frozenPricing = null) {
    // Description and recovery may retain a confirmed offer after the creation cutoff.
    const selection = makeSelection(input, Date.now(), true);
    const priceAmounts = frozenPricing === null ? selectionAmounts(selection) :
      validateFrozenPricing(selection, frozenPricing);
    const { unitAmount, amountOff, firstChargeAmount } = priceAmounts;
    const classic = selection.plan === "classic";
    const plus = selection.plan === "plus";
    const addon = selection.subscriptionKind === "classic_addon";
    const annual = selection.interval === "annual";
    const signature = selection.catalog === signatureCatalog;
    const name = signature ? "Signature" : classic ? "Classic" : `${plus ? "Plus" : "Pro"}${addon ? " Add-on" : ""}`;
    const price = dollars(firstChargeAmount);
    const cardPrice = price.replace("USD ", "");
    const cardUnit = classic || selection.offer === "plus_intro" ? "" : annual ? "/year" : "/month";
    const commonTax = "Applicable taxes are shown at checkout.";
    let billing;
    let renewal;
    let offerCopy = "";
    let offerSummary = "";

    if (classic) {
      billing = "Buy once. Use forever.";
      renewal = "No automatic renewal. AI & Cloud subscriptions are optional.";
      if (selection.offer === "classic_launch") {
        offerSummary = "Until Dec 31, 2026, 23:59 UTC";
        offerCopy = "Launch offer: USD $79 one-time; standard USD $129. " +
          "Create your checkout by December 31, 2026 at 23:59 UTC. " +
          "The checkout link remains valid for its original 12-hour payment window.";
      }
    } else if (selection.offer === "plus_intro") {
      billing = "First month · then USD $9/month";
      renewal = "Automatically renews at USD $9/month after the first billing period. " +
        "Cancel anytime in billing management before renewal.";
      offerCopy = "USD $3 for your first month, then USD $9/month. " +
        "For new subscribers who have never paid for Plus, Pro, or a Classic owner add-on; " +
        "a Classic license purchase alone does not exclude you. Once per person; " +
        "cancellation or refund does not restore eligibility. " +
        "Create your checkout by December 31, 2026 at 23:59 UTC. " +
        "The checkout link remains valid for its original 12-hour payment window.";
    } else {
      billing = annual ? "Billed yearly" : "Billed monthly";
      renewal = `Automatically renews at ${dollars(unitAmount)}/${annual ? "year" : "month"}. ` +
        "Cancel anytime in billing management before renewal.";
      if (addon) offerCopy = "Requires an active Classic license. The Plus first-month offer does not apply to add-ons.";
    }

    const points = signature ? [
      "Your name and seal on PNG and PDF exports",
      "Transparent backgrounds and 4× PNG",
      "All future version updates included",
      "5 active Share Preview Links · 90-day default expiry",
      "Use on up to 2 devices",
      "No monthly AI credits",
      "Keep professional exports even after a subscription ends."
    ] : classic ? [
      "PNG and PDF export without the WireMagic mark",
      "All future version updates included",
      "5 active Share Preview Links · 90-day default expiry",
      "Use on up to 2 devices",
      "No monthly AI credits; optional Plus or Pro Add-on"
    ] : [
      `${plus ? "200" : "800"} AI credits per month, including with yearly billing`,
      addon ? "Your Classic license already exports without the WireMagic mark" :
        "PNG and PDF export without the WireMagic mark while subscribed",
      "Your name and seal on PNG and PDF exports",
      "Transparent backgrounds and 4× PNG",
      `${plus ? "20" : "50"} active Share Preview Links · ${plus ? "180" : "365"}-day default expiry`,
      `Use on up to ${plus ? "2" : "3"} devices`
    ];
    const summary = `${name}: ${price}${classic ? " one-time" :
      selection.offer === "plus_intro" ? " for the first month, then USD $9/month" :
        `/${annual ? "year" : "month"}`}. ${renewal} ${commonTax}`;
    return Object.freeze({
      name,
      tagline: classic ? "A one-time license" : addon ? "AI & Cloud for Classic owners" :
        plus ? "AI-assisted wireframing" : "Higher AI capacity",
      price, billing, renewal, summary, points: Object.freeze(points), offerCopy, offerSummary,
      cardPrice, cardUnit, cardBilling: billing,
      unitAmount, amountOff, firstChargeAmount
    });
  }

  function checkoutBody(input) {
    // Server-frozen offers must remain recoverable after the campaign cutoff.
    const selection = makeSelection(input, Date.now(), true);
    const body = { plan: selection.plan };
    if (selection.plan !== "classic") {
      body.interval = selection.interval;
      body.subscriptionKind = selection.subscriptionKind;
    }
    body.pricing = { catalog: selection.catalog, offer: selection.offer };
    return body;
  }

  function parseCurrent(body) {
    const code = "billing_current_status_invalid";
    if (!hasExactKeys(body, currentKeys) || body.ok !== true ||
        typeof body.purchaseIntentId !== "string" || body.purchaseIntentId.length > 120 ||
        !/^bpint_[A-Za-z0-9._-]+$/u.test(body.purchaseIntentId) ||
        !statuses.includes(body.status) || !["classic", "plus", "studio"].includes(body.plan) ||
        !isIsoDate(body.updatedAt) || !isIsoDate(body.expiresAt) ||
        !(body.checkoutSessionId === null || (typeof body.checkoutSessionId === "string" &&
          body.checkoutSessionId.length > 0 && body.checkoutSessionId.length <= 120)) ||
        ![null, "standard", "classic_addon"].includes(body.subscriptionKind)) throw invalid(code);
    if (body.plan === "classic" ? body.interval !== null || body.subscriptionKind !== null :
      !["monthly", "annual"].includes(body.interval)) throw invalid(code);

    let selection = null;
    let pricing = null;
    if (body.pricing === null) {
      if (body.subscriptionKind !== null || body.status === "checkout_created") throw invalid(code);
    } else {
      if (body.checkoutSessionId === null ||
          (body.plan !== "classic" && body.subscriptionKind === null)) throw invalid(code);
      try {
        selection = makeSelection({
          plan: body.plan, interval: body.interval, subscriptionKind: body.subscriptionKind,
          catalog: body.pricing.catalog, offer: body.pricing.offer
        }, Date.now(), true);
        pricing = validateFrozenPricing(selection, body.pricing);
      } catch {
        throw invalid(code);
      }
    }
    if (["email_pending", "ready_for_checkout"].includes(body.status) &&
        (pricing !== null || body.checkoutSessionId !== null)) throw invalid(code);
    const kind = body.status === "ready_for_checkout" ? "ready" :
      body.status === "checkout_created" ? "recoverable" :
        ["processing", "email_pending"].includes(body.status) ? "processing" : "terminal";
    return Object.freeze({
      kind, status: body.status, purchaseIntentId: body.purchaseIntentId, expiresAt: body.expiresAt,
      plan: body.plan, interval: body.interval, subscriptionKind: body.subscriptionKind,
      selection, pricing
    });
  }

  global.WireMagicPurchasePricing = Object.freeze({
    catalog, disclosure, signatureCatalog, signatureDisclosure, campaignEndsAt, fromSearch, makeSelection, describe, checkoutBody, parseCurrent
  });
})(globalThis);
