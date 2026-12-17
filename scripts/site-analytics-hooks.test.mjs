/**
 * @file site-analytics-hooks.test — Executable website analytics hook tests
 * @module website/scripts
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const siteJs = await readFile(resolve(ROOT, "assets/site.js"), "utf8");
const purchaseSources = await Promise.all(["purchase-pricing", "purchase-flow"].map((name) =>
  readFile(resolve(ROOT, `assets/${name}.js`), "utf8")));
const DISCLOSURE = Object.freeze({
  version: "2026-09-20.v2",
  termsAccepted: true,
  refundPolicyAccepted: true,
  immediateDeliveryRequested: true
});

test("installer download clicks report analytics without intercepting native navigation", () => {
  class FakeAnchorElement {
    constructor() {
      this.dataset = {
        downloadPlatform: "macos",
        downloadArchitecture: "arm64",
        downloadChannel: "stable"
      };
      this.href = "https://updates.wiremagic.app/WireMagic.dmg";
      this.listeners = new Map();
    }

    addEventListener(type, listener) {
      this.listeners.set(type, listener);
    }
  }

  const link = new FakeAnchorElement();
  const events = [];
  let googleConversions = 0;
  const initDownloadLinks = compileFunctions(["initDownloadLinks"], {
    HTMLAnchorElement: FakeAnchorElement,
    document: { querySelectorAll: () => [link] },
    analytics: {
      currentPageSurface: () => "download",
      reportInstallerDownloadConversion: () => {
        googleConversions += 1;
        return true;
      },
      track: (eventName, properties) => events.push({ eventName, properties })
    }
  }).initDownloadLinks;

  initDownloadLinks();
  const event = { preventDefault: () => assert.fail("download navigation must not be intercepted") };
  link.listeners.get("click")(event);

  assert.equal(googleConversions, 1);
  assert.deepEqual(events, [{
    eventName: "website.download_clicked",
    properties: {
      downloadPlatform: "macos",
      downloadArchitecture: "arm64",
      downloadChannel: "stable",
      sourceSurface: "download"
    }
  }]);
});

test("purchase checkout executes durable-success analytics before redirect", async () => {
  const harness = createPurchaseFlowHarness();
  await harness.controller.bootstrap();
  assert.equal(harness.controller.getState().phase, "new");
  const state = await harness.controller.submit(harness.payload);
  assert.equal(state.phase, "redirecting");

  assert.deepEqual(
    harness.sequence.map((entry) => entry[0] === "track" ? `${entry[0]}:${entry[1]}` : entry[0]),
    [
      "current",
      "billing",
      "remember",
      "track:website.purchase_form_accepted",
      "billing",
      "track:website.checkout_redirected",
      "flush",
      "assign"
    ]
  );
  assert.equal(harness.sequence[0][1], "/billing/purchase/current/status");
  assert.deepEqual(harness.sequence[1], ["billing", "/billing/purchase/start", {
    plan: "plus",
    interval: "annual",
    email: "person@example.com",
    emailConfirmation: "person@example.com",
    handoffToken: "wm_handoff_analytics_test_confirmation",
    disclosure: DISCLOSURE
  }]);
  assert.deepEqual(harness.sequence[2], ["remember", {
    purchaseIntentId: "bpint_analytics_test_1",
    ...harness.payload.selection
  }]);
  assert.deepEqual(harness.sequence[4], ["billing", "/billing/checkout/session", {
    plan: "plus",
    interval: "annual",
    subscriptionKind: "standard",
    pricing: { catalog: "2026-09-20.v1", offer: "standard" }
  }]);
  assert.deepEqual(harness.tracks.map(({ eventName }) => eventName), [
    "website.purchase_form_accepted", "website.checkout_redirected"
  ]);
  assert.doesNotMatch(JSON.stringify(harness.tracks), /person@example|wm_handoff|bpint_|stripe\.com/u);
  await harness.controller.submit(harness.payload);
  await harness.controller.retry();
  assert.equal(harness.sequence.length, 8, "redirecting must not repeat accepted or redirected events");
});

test("recovered Checkout offers a deliberate change-plan action on purchase and cancel pages", async () => {
  const fixtures = JSON.parse(await readFile(resolve(ROOT, "scripts/fixtures/acquisition-contract.json"), "utf8"));
  let reads = 0;
  const h = createPurchaseFlowHarness({
    requestCurrent: async () => ++reads === 1 ? fixtures.intro : { ...fixtures.intro, status: "expired" },
    requestAbandon: async () => ({ ok: true, status: "expired" })
  });
  await h.controller.bootstrap();
  const panel = renderFlowForTest(h.controller.getState(), h.pricing);
  assert.equal(panel.querySelector("[data-flow-change-plan]").hidden, false);
  for (const path of ["purchase/index.html", "billing/cancel/index.html"]) {
    const html = await readFile(resolve(ROOT, path), "utf8");
    assert.match(html, /data-flow-change-plan hidden>Change plan<\/button>/u);
  }
  const state = await h.controller.changePlan();
  assert.equal(state.phase, "terminal");
  assert.deepEqual(h.sequence.filter((entry) => entry[0] === "billing"),
    [["billing", "/billing/checkout/abandon", {}]]);
  assert.deepEqual(h.assigned, ["/pricing/"]);
  assert.ok(h.sequence.some((entry) => entry[0] === "remember" && entry[1].purchaseIntentId === ""));
  assert.deepEqual(h.tracks.filter((event) => event.eventName === "website.purchase_plan_change_completed"), [{
    eventName: "website.purchase_plan_change_completed",
    properties: { plan: "plus", billingInterval: "monthly", billingKind: "standard", offer: "plus_intro" }
  }]);
});

test("purchase entry attribution separates site clicks from desktop handoff arrivals", () => {
  const purchaseEntrySurface = (referrer, handoff, origin = "https://wiremagic.ai") =>
    compileFunctions(["purchaseEntrySurface"], {
      document: { referrer },
      window: { location: { origin } },
      readPurchaseHandoffToken: () => handoff
    }).purchaseEntrySurface();
  assert.equal(purchaseEntrySurface("https://wiremagic.ai/pricing/?email=private@example.com", null), "pricing");
  assert.equal(purchaseEntrySurface("https://wiremagic.ai/billing/cancel/", null), "billing_cancel");
  assert.equal(purchaseEntrySurface("https://wiremagic.ai/pricing/", "wm_handoff_private"), "desktop_handoff");
  assert.equal(purchaseEntrySurface("https://example.com/pricing/", null), "direct_unknown");
  assert.equal(purchaseEntrySurface("", null), "direct_unknown");
  for (const code of ["zh-CN", "zh-TW", "ja", "de", "fr", "es", "pt-BR"]) {
    for (const suffix of ["", "/", "/?email=private@example.com#plans"]) {
      assert.equal(purchaseEntrySurface(`https://wiremagic.ai/${code}/pricing${suffix}`, null), "pricing");
    }
    assert.equal(purchaseEntrySurface(`https://wiremagic.ai/${code}/pricing/`, "wm_handoff_private"), "desktop_handoff");
  }
  for (const path of ["/xx/pricing/", "/zh/pricing/", "/fr/pricing/other/", "/help/pricing/"]) {
    assert.equal(purchaseEntrySurface(`https://wiremagic.ai${path}`, null), "direct_unknown");
  }
});

for (const failureCode of ["billing_network_error", "billing_provider_unavailable"]) {
  test(`ready checkout retry stays explicit and does not imply an existing checkout after ${failureCode}`, async () => {
    let reads = 0;
    let writes = 0;
    const harness = createPurchaseFlowHarness({
      requestCurrent: async () => {
        reads += 1;
        if (reads === 1) throw Object.assign(new Error("none"), { code: "billing_auth_required", status: 401 });
        return {
          ok: true, purchaseIntentId: "bpint_analytics_test_1", status: "ready_for_checkout",
          plan: "plus", interval: "annual", checkoutSessionId: null,
          updatedAt: "2026-09-20T00:00:00.000Z", expiresAt: "2026-09-20T00:30:00.000Z",
          subscriptionKind: null, pricing: null
        };
      },
      requestCheckout: async () => {
        writes += 1;
        if (writes === 1) throw Object.assign(new Error("checkout unavailable"), { code: failureCode, status: 502 });
        return { ok: true, url: "https://checkout.stripe.com/c/pay/test" };
      }
    });
    await harness.controller.bootstrap();
    await harness.controller.submit(harness.payload);
    assert.equal(harness.controller.getState().phase, "ready");
    const visible = renderFlowForTest(harness.controller.getState(), harness.pricing);
    assert.equal(visible.querySelector("[data-flow-resume]").hidden, false);
    assert.equal(visible.querySelector("[data-flow-resume]").disabled, false);
    assert.equal(visible.querySelector("[data-flow-retry]").hidden, false);
    assert.equal(visible.querySelector("[data-flow-title]").textContent, "We couldn’t prepare checkout");
    assert.match(visible.querySelector("[data-flow-copy]").textContent, /try again.*confirmed plan/u);
    assert.equal(visible.querySelector("[data-flow-resume]").textContent, "Try checkout again");
    const frozen = harness.pricing.parseCurrent(JSON.parse(await readFile(resolve(ROOT, "scripts/fixtures/acquisition-contract.json"), "utf8")).intro);
    const recovery = renderFlowForTest({ ...harness.controller.getState(), phase: "recoverable", current: frozen }, harness.pricing);
    assert.equal(recovery.querySelector("[data-flow-title]").textContent, "Continue your checkout");
    assert.equal(recovery.querySelector("[data-flow-resume]").textContent, "Continue original checkout");
    const handlers = new Map();
    const page = { querySelector: (selector) => ({ addEventListener: (_name, handler) => handlers.set(selector, handler) }) };
    compileFunctions(["wirePurchaseFlowActions"]).wirePurchaseFlowActions(page, harness.controller);
    const html = await readFile(resolve(ROOT, "purchase/index.html"), "utf8");
    assert.match(html, /data-flow-retry hidden>Check again<\/button>/u);
    assert.match(html, /data-flow-resume hidden>Continue original checkout<\/button>/u);
    handlers.get("[data-flow-retry]")();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(reads, 3);
    assert.equal(writes, 1);
    assert.deepEqual(harness.assigned, []);
    handlers.get("[data-flow-resume]")();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(writes, 2);
    assert.deepEqual(harness.assigned, ["https://checkout.stripe.com/c/pay/test"]);
    assert.equal(harness.sequence.filter((entry) => entry[0] === "billing" && entry[1].endsWith("/start")).length, 1);
  });
}

test("an unquoted email-pending purchase hides the attempted price and does not claim payment processing", async () => {
  let reads = 0;
  const harness = createPurchaseFlowHarness({
    requestCurrent: async () => {
      if (++reads === 1) throw Object.assign(new Error("none"), { code: "billing_auth_required", status: 401 });
      return { ok: true, status: "email_pending", purchaseIntentId: "bpint_other_legacy",
        plan: "classic", interval: null, checkoutSessionId: null,
        updatedAt: "2026-09-20T00:00:00.000Z", expiresAt: "2026-09-20T00:30:00.000Z",
        subscriptionKind: null, pricing: null };
    },
    requestStart: async () => { throw Object.assign(new Error("lost reply"), { code: "billing_network_error" }); }
  });
  await harness.controller.bootstrap();
  await harness.controller.submit(harness.payload);
  const state = harness.controller.getState();
  assert.equal(state.phase, "processing");
  assert.equal(state.snapshot, null);
  const panel = renderFlowForTest(state, harness.pricing);
  assert.equal(panel.querySelector("[data-flow-order]").hidden, true);
  assert.equal(panel.querySelector("[data-flow-title]").textContent, "This purchase needs attention");
  assert.equal(panel.querySelector("[data-flow-resume]").hidden, true);
  assert.deepEqual(harness.assigned, []);
});

test("purchase start and checkout failures emit bounded stage diagnostics", async () => {
  const startError = Object.assign(new Error("offline person@example.com"), {
    code: "billing_network_error",
    privateDetail: "must-not-be-sent"
  });
  const startResult = createPurchaseFlowHarness({
    requestStart: async () => { throw startError; }
  });
  await startResult.controller.bootstrap();
  await startResult.controller.submit(startResult.payload);
  assert.deepEqual(startResult.assigned, []);
  assert.deepEqual(startResult.tracks, [
    {
      eventName: "website.purchase_flow_failed",
      properties: {
        failureStage: "purchase_start",
        failureCategory: "network",
        plan: "plus",
        billingInterval: "annual",
        billingKind: "standard",
        offer: "standard"
      }
    }
  ]);
  assert.equal(startResult.controller.getState().phase, "reconfirm");
  assert.doesNotMatch(JSON.stringify(startResult.tracks), /person@example|must-not-be-sent|offline/u);

  for (const invalidUrl of [
    "https://example.com/not-stripe",
    "http://checkout.stripe.com/c/pay/test",
    "://malformed-private-target",
    "https://person:secret@checkout.stripe.com/c/pay/test",
    "https://checkout.stripe.com:8443/c/pay/test"
  ]) {
    const checkoutResult = createPurchaseFlowHarness({
      requestCheckout: async () => ({ ok: true, url: invalidUrl })
    });
    await checkoutResult.controller.bootstrap();
    await checkoutResult.controller.submit(checkoutResult.payload);
    assert.deepEqual(checkoutResult.assigned, []);
    assert.equal(checkoutResult.controller.getState().phase, "reconfirm");
    assert.deepEqual(checkoutResult.tracks.map(({ eventName, properties }) => ({
      eventName,
      failureStage: properties.failureStage,
      failureCategory: properties.failureCategory
    })), [
      {
        eventName: "website.purchase_form_accepted",
        failureStage: undefined,
        failureCategory: undefined
      },
      {
        eventName: "website.purchase_flow_failed",
        failureStage: "checkout_session",
        failureCategory: "provider"
      }
    ]);
    assert.doesNotMatch(JSON.stringify(checkoutResult.tracks), /example\.com|stripe\.com|malformed|secret/u);
  }
});

test("standard and Classic add-on CTA choices keep distinct billing kinds", () => {
  const { purchaseSelectionFromHref, purchasePlanAnalyticsProperties } = compileFunctions(
    ["purchaseSelectionFromHref", "purchasePlanAnalyticsProperties"], {
      window: { location: { href: "https://wiremagic.ai/pricing/" } },
      normalizePlanCode: (plan) => ({ plus: "plus", pro: "studio", classic: "classic" })[plan] ?? null
    }
  );
  const standard = purchaseSelectionFromHref("/purchase/?plan=plus&interval=monthly&offer=plus_intro");
  const addon = purchaseSelectionFromHref("/purchase/?plan=plus&interval=monthly&subscriptionKind=classic_addon&offer=standard");
  assert.equal(standard.billingKind, "standard");
  assert.equal(addon.billingKind, "classic_addon");
  assert.equal(purchasePlanAnalyticsProperties({ plan: "plus", interval: "monthly", subscriptionKind: "classic_addon", offer: "standard" }).billingKind,
    "classic_addon");
});

test("purchase status reconciliation does not emit an unsupported analytics failure stage", async () => {
  const harness = createPurchaseFlowHarness({
    requestCurrent: async () => {
      throw Object.assign(new Error("private status response"), {
        code: "billing_network_error",
        privateDetail: "person@example.com"
      });
    }
  });
  const state = await harness.controller.bootstrap();
  assert.equal(state.phase, "blocked");
  assert.deepEqual(harness.tracks, []);
  assert.deepEqual(harness.assigned, []);
});

test("terminal purchase polling emits exactly once and stops scheduling", async () => {
  const statuses = ["processing", "active"];
  const scheduled = [];
  const tracks = [];
  const pollPurchaseStatus = compileFunctions(
    ["pollPurchaseStatus"],
    {
      billingGet: async () => ({ status: statuses.shift() }),
      renderPurchaseStatus: () => undefined,
      statusPresentation: (status) => ({ status }),
      isTerminalPurchaseStatus: (status) => status === "active",
      analytics: {
        track: (eventName, properties) => tracks.push({ eventName, properties })
      },
      rememberedPurchaseAnalyticsProperties: () => ({
        plan: "plus",
        billingInterval: "annual"
      }),
      billingErrorMessage: () => "unavailable",
      window: {
        setTimeout: (callback) => scheduled.push(callback)
      }
    }
  ).pollPurchaseStatus;

  await pollPurchaseStatus({}, "purchase_test_1");
  assert.equal(scheduled.length, 1);
  await scheduled.shift()();

  assert.deepEqual(tracks, [
    {
      eventName: "website.purchase_status_resolved",
      properties: {
        purchaseStatus: "active",
        plan: "plus",
        billingInterval: "annual"
      }
    }
  ]);
  assert.equal(scheduled.length, 0);
});

test("login and every logout terminal execute the intended identity order", () => {
  const operations = [];
  const analytics = {
    identifyAccount: (accountId, expiresAt) =>
      operations.push(["identify", accountId, expiresAt]),
    track: (eventName, properties) => operations.push(["track", eventName, properties]),
    resetAccount: () => operations.push(["reset"]),
    flush: () => operations.push(["flush"])
  };
  const hooks = compileFunctions(
    [
      "recordLoginVerifyAnalytics",
      "recordAccountLogoutAnalytics",
      "trackAccountAction",
      "analyticsFailureCategory"
    ],
    { analytics }
  );

  hooks.recordLoginVerifyAnalytics({
    account: { id: "acct_test" },
    sessionExpiresAt: "2026-08-02T00:00:00.000Z",
    entitlement: { plan: "plus" }
  });
  assert.deepEqual(operations.map((entry) => entry[0]), ["identify", "track"]);
  assert.equal(operations[1][2].accountAction, "login_verify");

  operations.length = 0;
  hooks.recordAccountLogoutAnalytics({ renderSignedOut: true, analyticsOutcome: "local_only" });
  assert.deepEqual(operations.map((entry) => entry[0]), ["track", "reset", "flush"]);

  operations.length = 0;
  hooks.recordAccountLogoutAnalytics({ renderSignedOut: false, analyticsOutcome: "failed" });
  assert.deepEqual(operations.map((entry) => entry[0]), ["track", "flush"]);
  assert.deepEqual(operations[0][2], {
    accountAction: "logout",
    outcome: "failed",
    failureCategory: "unknown"
  });
});

test("CTA actions and billing failure categories preserve business meaning", () => {
  const hooks = compileFunctions(["purchaseCtaAction", "analyticsFailureCategory"]);

  assert.equal(hooks.purchaseCtaAction("download", false), "download");
  assert.equal(hooks.purchaseCtaAction("purchase", true), "purchase");
  assert.equal(hooks.purchaseCtaAction("download", true), "download");
  assert.equal(hooks.purchaseCtaAction("not_found", true), undefined);

  assert.equal(
    hooks.analyticsFailureCategory({ code: "billing_checkout_missing_url" }),
    "provider"
  );
  assert.equal(
    hooks.analyticsFailureCategory({ code: "billing_portal_configuration_invalid" }),
    "configuration"
  );
  assert.equal(
    hooks.analyticsFailureCategory({ code: "billing_account_invalid_request", status: 400 }),
    "validation"
  );
});

test("download target detection recommends only a reliable platform and architecture", async () => {
  const hooks = compileFunctions(["detectDownloadTarget"]);

  assert.deepEqual(
    await hooks.detectDownloadTarget({ userAgentData: { platform: "Windows" } }),
    { platform: "windows", architecture: null }
  );
  assert.deepEqual(
    await hooks.detectDownloadTarget({
      userAgentData: {
        platform: "macOS",
        getHighEntropyValues: async () => ({ architecture: "arm" })
      }
    }),
    { platform: "macos", architecture: "arm64" }
  );
  assert.deepEqual(await hooks.detectDownloadTarget({ platform: "MacIntel" }), {
    platform: "macos",
    architecture: null
  });
  assert.equal(await hooks.detectDownloadTarget({ platform: "Linux x86_64" }), null);
});

test("pages without download choices do not request device hints", async () => {
  const hooks = compileFunctions(["initDownloadRecommendation"], {
    document: { querySelector: () => null },
    detectDownloadTarget: () => assert.fail("device hints are only needed for download choices")
  });
  await hooks.initDownloadRecommendation();
});

test("Windows download recommendation requires a compatible 64-bit x86 signal", async () => {
  const hooks = compileFunctions(["detectDownloadTarget"]);
  const unknown = { platform: "windows", architecture: null };
  const x64 = { platform: "windows", architecture: "x64" };
  assert.deepEqual(await hooks.detectDownloadTarget({
    userAgentData: { platform: "Windows", getHighEntropyValues: async (keys) => {
      assert.deepEqual(keys, ["architecture", "bitness"]);
      return { architecture: "x86", bitness: "64" };
    } }
  }), x64);
  for (const hints of [
    { architecture: "x86", bitness: "32" },
    { architecture: "arm", bitness: "64" },
    { architecture: "arm64", bitness: "64" },
    { architecture: "x86" }
  ]) {
    assert.deepEqual(await hooks.detectDownloadTarget({
      userAgentData: { platform: "Windows", ...hints }
    }), unknown);
  }
  for (const userAgent of [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    "Mozilla/5.0 (Windows NT 10.0; WOW64)"
  ]) {
    assert.deepEqual(await hooks.detectDownloadTarget({ platform: "Win32", userAgent }), x64);
  }
  assert.deepEqual(await hooks.detectDownloadTarget({ platform: "Win32" }), unknown);
  assert.deepEqual(await hooks.detectDownloadTarget({
    platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; ARM64)"
  }), unknown);
  assert.deepEqual(await hooks.detectDownloadTarget({
    userAgentData: { platform: "Windows", getHighEntropyValues: async () => { throw new Error("unavailable"); } }
  }), unknown);
});

test("billing-cancel retry records the purchase intent before browser navigation", () => {
  const operations = [];
  const hooks = compileFunctions(
    ["recordBillingCancelRetryAnalytics"],
    {
      analytics: {
        track: (eventName, properties) => operations.push(["track", eventName, properties]),
        flush: () => operations.push(["flush"])
      },
      purchaseEnabled: true,
      rememberedPurchaseAnalyticsProperties: () => ({
        plan: "plus",
        billingInterval: "annual"
      })
    }
  );

  hooks.recordBillingCancelRetryAnalytics();
  assert.deepEqual(operations, [
    [
      "track",
      "website.cta_clicked",
      {
        sourceSurface: "billing_cancel",
        targetSurface: "purchase",
        ctaAction: "purchase",
        purchaseEnabled: true,
        plan: "plus",
        billingInterval: "annual"
      }
    ],
    ["flush"]
  ]);
});

test("pricing analytics remains limited to a genuine user change", () => {
  const body = extractFunction("initPricingPage");
  const changeListener = body.match(/addEventListener\("change", \(\) => \{([\s\S]*?)\n\s*\}\);/u)?.[1];
  assert.ok(changeListener);
  assert.match(changeListener, /website\.pricing_interval_changed/u);
  assert.doesNotMatch(body.match(/addEventListener\("pageshow"[^\n]*/u)?.[0] ?? "", /analytics/u);
  assert.doesNotMatch(body.match(/addEventListener\("input"[^\n]*/u)?.[0] ?? "", /analytics/u);
});

test("account summary only resets identity for definitive auth loss", () => {
  const hooks = compileFunctions(["shouldResetAnalyticsIdentityForAccountError"]);
  assert.equal(hooks.shouldResetAnalyticsIdentityForAccountError({ status: 401 }), true);
  assert.equal(
    hooks.shouldResetAnalyticsIdentityForAccountError({
      code: "billing_account_session_invalid",
      status: 401
    }),
    true
  );
  assert.equal(
    hooks.shouldResetAnalyticsIdentityForAccountError({
      code: "billing_network_error",
      status: 503
    }),
    false
  );
});

function createPurchaseFlowHarness(options = {}) {
  class Clock extends Date {
    static now() { return Date.parse("2026-09-20T00:00:00.000Z"); }
  }
  const context = vm.createContext({ URL, URLSearchParams, Date: Clock });
  purchaseSources.forEach((source) => vm.runInContext(source, context));
  const pricing = context.WireMagicPurchasePricing;
  const sequence = [];
  const tracks = [];
  const assigned = [];
  const states = [];
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const hooks = compileFunctions([
    "createWebsitePurchaseFlow", "trackPurchaseFlowFailure", "purchasePlanAnalyticsProperties",
    "normalizePlanCode", "analyticsFailureCategory"
  ], {
    purchasePricing: pricing,
    PUBLIC_PLAN_TO_INTERNAL: { classic: "classic", plus: "plus", pro: "studio", studio: "studio" },
    billingGet: async (path) => {
      sequence.push(["current", path]);
      if (options.requestCurrent) return options.requestCurrent();
      throw Object.assign(new Error("No current purchase"), { code: "billing_auth_required", status: 401 });
    },
    billingJson: async (path, body) => {
      sequence.push(["billing", path, copy(body)]);
      if (path === "/billing/purchase/start") {
        return options.requestStart ? options.requestStart(body) : {
          ok: true, status: "ready_for_checkout", purchaseIntentId: "bpint_analytics_test_1",
          expiresAt: "2026-09-20T00:30:00.000Z"
        };
      }
      if (path === "/billing/checkout/abandon") {
        return options.requestAbandon ? options.requestAbandon(body) : { ok: true, status: "expired" };
      }
      assert.equal(path, "/billing/checkout/session");
      return options.requestCheckout ? options.requestCheckout(body) : {
        ok: true, url: "https://checkout.stripe.com/c/pay/test"
      };
    },
    billingFetch: async (path, init) => {
      sequence.push(["account", path, copy(init)]);
      return options.requestAccount?.(path, init);
    },
    rememberPurchase: (value) => sequence.push(["remember", copy(value)]),
    analytics: {
      track: (eventName, properties) => {
        const safeProperties = copy(properties);
        sequence.push(["track", eventName, safeProperties]);
        tracks.push({ eventName, properties: safeProperties });
      },
      flush: () => sequence.push(["flush"])
    },
    window: {
      WireMagicPurchaseFlow: context.WireMagicPurchaseFlow,
      location: { assign: (url) => { sequence.push(["assign", url]); assigned.push(url); } }
    }
  });
  const payload = {
    selection: copy(pricing.makeSelection({ plan: "plus", interval: "annual" })),
    email: "person@example.com",
    emailConfirmation: "person@example.com",
    handoffToken: "wm_handoff_analytics_test_confirmation",
    disclosure: DISCLOSURE
  };
  return {
    controller: hooks.createWebsitePurchaseFlow((state) => states.push(state), options.entryMode),
    createFlow: hooks.createWebsitePurchaseFlow, pricing, payload, sequence, tracks, assigned, states
  };
}

test("account purchase sends only verified account preconditions and recovers after session loss", async () => {
  const absent = (code) => Object.assign(new Error(code), { code, status: 401 });
  let identity = { id: "acct_1", email: "owner@example.com" };
  const h = createPurchaseFlowHarness({
    entryMode: "new_purchase",
    requestAccount: async (path) => {
      if (path === "/billing/purchase/current/status") throw absent("billing_purchase_session_missing");
      if (path === "/billing/purchase/start") return {
        ok: true, status: "ready_for_checkout", purchaseIntentId: "bpint_account_1",
        expiresAt: "2026-09-20T00:30:00.000Z"
      };
      return { ok: true, url: "https://checkout.stripe.com/c/pay/account" };
    }
  });
  const controller = h.createFlow(() => {}, "new_purchase", () => identity,
    (error) => { if (error.code === "billing_auth_required") identity = null; },
    () => identity ? "account_session" : "email_entry");
  await controller.bootstrap();
  assert.equal(identity?.email, "owner@example.com");
  await controller.submit(h.payload);
  const accountStart = h.sequence.find((item) => item[0] === "account" && item[1] === "/billing/purchase/start");
  assert.equal(accountStart[2].headers["X-WireMagic-Purchase-Mode"], "account");
  const body = JSON.parse(accountStart[2].body);
  assert.equal(body.expectedAccountId, "acct_1");
  assert.equal(body.expectedEmail, "owner@example.com");
  assert.equal(body.useAccountEmail, true);
  assert.equal("email" in body, false);
  assert.equal("emailConfirmation" in body, false);
  assert.ok(h.sequence.some((item) => item[0] === "account" && item[1] === "/billing/checkout/session"));
  assert.ok(h.tracks.every((event) => event.properties.identityMethod === "account_session"));

  const lost = createPurchaseFlowHarness({
    entryMode: "new_purchase",
    requestAccount: async () => { throw absent("billing_auth_required"); }
  });
  identity = { id: "acct_1", email: "owner@example.com" };
  const recovered = lost.createFlow(() => {}, "new_purchase", () => identity,
    (error) => { if (error.code === "billing_auth_required") identity = null; });
  await recovered.bootstrap();
  assert.equal(identity, null);
  assert.equal(recovered.getState().canSubmit, true);
  await recovered.submit(lost.payload);
  assert.ok(lost.sequence.some((item) => item[0] === "billing" && item[1] === "/billing/purchase/start"));
  assert.ok(!lost.sequence.some((item) => item[0] === "account" && item[1] === "/billing/purchase/start"));
});

test("Google pending account flow allows explicit binding when pending lookup finishes after email verification", async () => {
  class Element { constructor() { this.hidden = false; this.disabled = false; this.listeners = new Map(); } addEventListener(name, listener) { this.listeners.set(name, listener); } }
  class Input extends Element { constructor(value = "") { super(); this.value = value; } }
  class Form extends Element {
    constructor(values) { super(); this.values = values; this.elements = { namedItem: (name) => values[name] }; }
    querySelector(selector) { return selector === "input[name='code']" ? this.values.code : new Element(); }
  }
  class Anchor extends Element { href = ""; }
  class Button extends Element {}
  const login = new Form({ email: new Input() });
  const code = new Form({ code: new Input() });
  const link = new Anchor();
  const panel = new Element();
  const bind = new Button();
  const cancel = new Button();
  const message = new Element();
  const elements = new Map([
    ["[data-account-login-form]", login], ["[data-account-code-form]", code],
    ["[data-google-login]", link], ["[data-google-login-message]", message],
    ["[data-google-bind-panel]", panel], ["[data-google-bind]", bind],
    ["[data-google-cancel]", cancel]
  ]);
  const page = { dataset: {}, querySelector: (selector) => elements.get(selector) ?? null };
  const requests = [];
  const destinations = [];
  let resolvePending;
  const pendingLookup = new Promise((resolve) => { resolvePending = resolve; });
  compileFunctions(["initAccountPage"], {
    document: { querySelector: () => page },
    window: { WireMagicAccountDevices: null, location: { search: "?google=pending",
      origin: "https://wiremagic.ai", assign: (url) => destinations.push(url) } },
    googleLoginEnabled: true, HTMLAnchorElement: Anchor, HTMLFormElement: Form,
    HTMLInputElement: Input, HTMLButtonElement: Button, HTMLElement: Element,
    googleLoginStartUrl: () => "https://api.wiremagic.ai/billing/account/google/start?return=%2Faccount%2F",
    renderAccountSignedOut: () => { page.dataset.accountState = "signed-out"; },
    renderAccountSummary: () => { page.dataset.accountState = "signed-in"; },
    focusAccountDevicesFromHash: () => {}, renderAccountCodeStep: () => {},
    recordLoginVerifyAnalytics: () => {}, trackAccountAction: () => {},
    currentBillingLocale: () => "en", setButtonBusy: () => {},
    inputValue: (form, name) => form.values[name]?.value ?? "",
    isPlausibleEmail: (value) => value.includes("@"),
    showMessage: (node, value) => { if (node) node.message = value; },
    billingGet: async (path) => { requests.push(path); return pendingLookup; },
    billingJson: async (path, body) => {
      requests.push([path, body]);
      if (path.endsWith("/request")) return { debugCode: "123456" };
      if (path.endsWith("/verify")) return { account: { id: "acct_1" } };
      return { returnUrl: "https://wiremagic.ai/purchase/?plan=plus" };
    }
  }).initAccountPage();
  login.values.email.value = "owner@example.com";
  assert.equal(panel.hidden, true);
  await login.listeners.get("submit")({ preventDefault() {} });
  assert.equal(code.values.code.value, "123456");
  await code.listeners.get("submit")({ preventDefault() {} });
  assert.equal(panel.hidden, true);
  resolvePending({ email: "owner@example.com" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(message.message, /Verify this email once/u);
  assert.equal(panel.hidden, false);
  assert.equal(destinations.length, 0, "email verification alone must not bind or redirect");
  await bind.listeners.get("click")();
  assert.deepEqual(requests.slice(-2), [
    ["/billing/account/login/verify", { email: "owner@example.com", code: "123456" }],
    ["/billing/account/google/bind", {}]
  ]);
  assert.deepEqual(destinations, ["https://wiremagic.ai/purchase/?plan=plus"]);
});

function renderFlowForTest(state, pricing) {
  function node() {
    const children = new Map();
    return { hidden: false, disabled: false, textContent: "", hasAttribute: () => false,
      querySelector(selector) {
        if (!children.has(selector)) children.set(selector, node());
        return children.get(selector);
      }
    };
  }
  const page = node();
  compileFunctions(["renderPurchaseFlowPanel", "setText", "statusPresentation", "billingErrorMessage"], { purchasePricing: pricing })
    .renderPurchaseFlowPanel(page, state);
  return page.querySelector("[data-purchase-flow-panel]");
}

test("paused purchase admissions show maintenance without fallback or automatic repeated writes", async () => {
  const fixtures = JSON.parse(await readFile(resolve(ROOT, "scripts/fixtures/acquisition-contract.json"), "utf8"));
  const failure = (code, status) => Object.assign(new Error(code), { code, status });
  for (const scenario of ["start", "ready", "frozen"]) {
    let reads = 0;
    const h = createPurchaseFlowHarness({
      requestCurrent: async () => {
        reads += 1;
        if (scenario === "frozen") return fixtures.intro;
        if (scenario === "start" || reads === 1) throw failure("billing_auth_required", 401);
        return { ...fixtures.ready, purchaseIntentId: "bpint_analytics_test_1", interval: "annual" };
      },
      requestStart: scenario === "start" ? async () => { throw failure("billing_public_purchase_disabled", 404); } : undefined,
      requestCheckout: async () => { throw failure("billing_checkout_paused", 503); }
    });
    await h.controller.bootstrap();
    if (scenario === "frozen") await h.controller.resume();
    else await h.controller.submit(h.payload);
    const state = h.controller.getState();
    assert.equal(state.phase, { start: "reconfirm", ready: "ready", frozen: "recoverable" }[scenario]);
    const panel = renderFlowForTest(state, h.pricing);
    assert.equal(panel.querySelector("[data-flow-title]").textContent, "Checkout is temporarily unavailable");
    assert.match(panel.querySelector("[data-flow-copy]").textContent, /temporarily unavailable/);
    assert.equal(state.canSubmit, false);
    assert.deepEqual(h.assigned, []);
    const paths = () => h.sequence.filter((entry) => entry[0] === "billing").map((entry) => entry[1]);
    const expected = scenario === "start" ? ["/billing/purchase/start"] : scenario === "frozen"
      ? ["/billing/checkout/session"] : ["/billing/purchase/start", "/billing/checkout/session"];
    assert.deepEqual(paths(), expected);
    await h.controller.submit(h.payload);
    await h.controller.retry();
    assert.deepEqual(paths(), expected, "blocked submission and explicit status refresh cannot issue payment writes");
    if (scenario !== "start") {
      await h.controller.resume();
      assert.deepEqual(paths(), [...expected, "/billing/checkout/session"], "deliberate resume never repeats start");
    }
  }
});

function compileFunctions(names, bindings = {}) {
  const bindingNames = Object.keys(bindings);
  const source = [...new Set([...names, "commerceText", "commerceQuote", "siteLanguageHref"])].map(extractFunction).join("\n");
  return new Function(
    ...bindingNames,
    `${source}\nreturn { ${names.join(", ")} };`
  )(...bindingNames.map((name) => bindings[name]));
}

function extractFunction(name) {
  const start = siteJs.indexOf(`function ${name}(`);
  const asyncStart = siteJs.indexOf(`async function ${name}(`);
  const actualStart = asyncStart >= 0 && (start < 0 || asyncStart < start) ? asyncStart : start;
  assert.notEqual(actualStart, -1, `${name} must exist`);
  const nextFunction = siteJs.indexOf("\nfunction ", actualStart + 1);
  const nextAsyncFunction = siteJs.indexOf("\nasync function ", actualStart + 1);
  const candidates = [nextFunction, nextAsyncFunction].filter((value) => value >= 0);
  const end = candidates.length > 0 ? Math.min(...candidates) : siteJs.length;
  return siteJs.slice(actualStart, end);
}

function oldPaidProAnnual(fixtures) {
  return { ...fixtures.active, plan: "studio", interval: "annual", pricing: {
    ...fixtures.active.pricing, offer: "standard", unitAmount: 19000, amountOff: 0, firstChargeAmount: 19000
  } };
}

test("new purchase entry never remembers or renders old Pro pricing during a fresh Plus attempt", async () => {
  const fixtures = JSON.parse(await readFile(resolve(ROOT, "scripts/fixtures/acquisition-contract.json"), "utf8"));
  const h = createPurchaseFlowHarness({ entryMode: "new_purchase", requestCurrent: async () => oldPaidProAnnual(fixtures) });
  await h.controller.bootstrap();
  assert.equal(h.controller.getState().phase, "new");
  assert.deepEqual(h.sequence, [["current", "/billing/purchase/current/status"]]);
  h.payload.selection = h.pricing.fromSearch("?plan=plus&interval=annual&offer=standard");
  await h.controller.submit(h.payload);
  for (const state of h.states.filter((state) => ["starting", "opening"].includes(state.phase))) {
    const panel = renderFlowForTest(state, h.pricing);
    const order = panel.querySelector("[data-flow-order]");
    assert.equal(order.querySelector("[data-flow-plan]").textContent, "Plus · USD $90");
    assert.doesNotMatch(order.querySelector("[data-flow-billing]").textContent, /190/);
  }
  assert.doesNotMatch(JSON.stringify(h.sequence), /studio|190/);
  const requests = h.sequence.filter((entry) => entry[0] === "billing");
  assert.deepEqual(requests.map((entry) => entry[1]), ["/billing/purchase/start", "/billing/checkout/session"]);
  assert.ok(requests.every((entry) => entry[2].plan === "plus" && entry[2].interval === "annual"));
});

for (const search of ["?plan=classic&offer=classic_launch", "?plan=plus&interval=monthly&offer=plus_intro"]) {
test(`actual purchase initializer keeps a retired link closed: ${search}`, async () => {
  const h = createPurchaseFlowHarness({});
  function node() {
    const children = new Map();
    return { dataset: {}, hidden: false, textContent: "", hasAttribute: () => false,
      replaceChildren(...items) { this.items = items; },
      querySelector(selector) { if (!children.has(selector)) children.set(selector, node()); return children.get(selector); },
      querySelectorAll: () => [] };
  }
  class Input { constructor(name, value = "", checked = false) { Object.assign(this, { name, value, checked, disabled: false }); } addEventListener() {} }
  const fields = [new Input("plan"), new Input("email"), new Input("emailConfirmation"), new Input("terms"), new Input("digitalDelivery"),
    new Input("interval", "annual", true), new Input("interval", "monthly")];
  class Form {
    dataset = {};
    elements = { namedItem: (name) => fields.find((field) => field.name === name) };
    querySelector(selector) { return selector === "input[name='plan']" ? this.elements.namedItem("plan") : null; }
    querySelectorAll(selector) { return fields.filter((field) => selector.includes(`name='${field.name}'`)); }
    addEventListener() {}
  }
  const page = node(); const form = new Form(); const query = page.querySelector.bind(page);
  page.querySelector = (selector) => selector === "[data-purchase-form]" ? form : query(selector);
  let controller;
  compileFunctions(["initPurchasePage", "billingErrorMessage", "updateSelectedPlanPanel", "renderPurchaseFlowPanel", "setText", "statusPresentation", "showMessage"], {
    document: { querySelector: () => page, createElement: () => node() }, HTMLFormElement: Form, HTMLInputElement: Input, HTMLElement: Object,
    purchaseEnabled: true, purchasePricing: h.pricing,
    googleLoginEnabled: false,
    window: { WireMagicPurchaseFlow: {}, addEventListener() {}, setTimeout() {}, location: { search } },
    createWebsitePurchaseFlow: (onState, entryMode) => { controller = h.createFlow(onState, entryMode); return controller; },
    setFormDisabled: (_form, disabled) => fields.forEach((field) => { field.disabled = disabled; }),
    wirePurchaseFlowActions: () => {}, readPurchaseHandoffToken: () => null, purchaseEntrySurface: () => "direct_unknown",
    purchasePlanAnalyticsProperties: (selection) => ({ plan: selection.plan, offer: selection.offer }),
    analytics: { track: () => {} }
  }).initPurchasePage();
  await new Promise((resolve) => setImmediate(resolve));
  if (search.includes("plus_intro")) {
    const panel = page.querySelector("[data-purchase-flow-panel]");
    assert.equal(panel.hidden, false);
    assert.match(panel.querySelector("[data-flow-copy]").textContent, /offer has ended/);
    assert.doesNotMatch(panel.querySelector("[data-flow-copy]").textContent, /\$9/);
    assert.deepEqual(h.sequence.filter(([name]) => name === "billing"), []);
  }
  assert.equal(page.querySelector("[data-purchase-editor]").hidden, true);
  assert.equal(form.elements.namedItem("plan").value, "");
  assert.notEqual(page.querySelector("[data-selected-plan-name]").textContent, "Classic");
  assert.equal(page.querySelector("[data-selected-plan-price]").textContent, "");
  assert.ok(fields.every((field) => field.disabled));
});
}

for (const validSelection of [true, false]) {
  test(`actual purchase initializer ${validSelection ? "opens fresh URL confirmation" : "keeps invalid URL closed"} after old paid Pro`, async () => {
    const fixtures = JSON.parse(await readFile(resolve(ROOT, "scripts/fixtures/acquisition-contract.json"), "utf8"));
    const h = createPurchaseFlowHarness({ requestCurrent: async () => oldPaidProAnnual(fixtures) });
    function node() {
      const children = new Map();
      return { dataset: {}, hidden: false, textContent: "", hasAttribute: () => false,
        replaceChildren(...items) { this.items = items; },
        querySelector(selector) {
          if (!children.has(selector)) children.set(selector, node());
          return children.get(selector);
        },
        querySelectorAll: () => []
      };
    }
    class Input {
      constructor(name, value = "", checked = false) { Object.assign(this, { name, value, checked, disabled: false }); }
      addEventListener() {}
    }
    const fields = [new Input("plan"), new Input("email", "previous@example.com"),
      new Input("emailConfirmation", "previous@example.com"), new Input("terms", "", true),
      new Input("digitalDelivery", "", true), new Input("interval", "annual", true),
      new Input("interval", "monthly")];
    class Form {
      dataset = {};
      elements = { namedItem: (name) => fields.find((field) => field.name === name) };
      querySelector(selector) { return selector === "input[name='plan']" ? this.elements.namedItem("plan") : null; }
      querySelectorAll(selector) { return fields.filter((field) => selector.includes(`name='${field.name}'`)); }
      addEventListener() {}
    }
    const page = node();
    const form = new Form();
    const query = page.querySelector.bind(page);
    page.querySelector = (selector) => selector === "[data-purchase-form]" ? form : query(selector);
    let controller;
    const bindings = {
      document: { querySelector: () => page, createElement: () => node() }, HTMLFormElement: Form, HTMLInputElement: Input, HTMLElement: Object,
      purchaseEnabled: true, purchasePricing: h.pricing,
      googleLoginEnabled: false,
    window: { WireMagicPurchaseFlow: {}, addEventListener() {}, setTimeout() {}, location: { search: validSelection
        ? "?plan=plus&interval=annual&offer=standard" : "?plan=plus&interval=annual&offer=plus_intro" } },
      createWebsitePurchaseFlow: (onState, entryMode) => {
        controller = h.createFlow(onState, entryMode);
        return controller;
      },
      setFormDisabled: (_form, disabled) => fields.forEach((field) => { field.disabled = disabled; }),
      wirePurchaseFlowActions: () => {}, readPurchaseHandoffToken: () => null,
      purchaseEntrySurface: () => "pricing",
      purchasePlanAnalyticsProperties: (selection) => ({ plan: selection.plan, billingInterval: selection.interval, offer: selection.offer }),
      analytics: { track: (eventName, properties) => h.tracks.push({ eventName, properties }) }
    };
    compileFunctions(["initPurchasePage", "billingErrorMessage", "updateSelectedPlanPanel", "renderPurchaseFlowPanel", "setText", "statusPresentation", "showMessage"], bindings)
      .initPurchasePage();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(page.querySelector("[data-purchase-editor]").hidden, !validSelection);
    assert.equal(controller.getState().canSubmit, validSelection);
    assert.ok(fields.every((field) => field.disabled === !validSelection));
    assert.deepEqual(h.sequence.filter((entry) => entry[0] === "billing"), []);
    assert.deepEqual(h.tracks.filter((event) => event.eventName === "website.purchase_quote_viewed"),
      validSelection ? [{ eventName: "website.purchase_quote_viewed", properties: {
        purchaseEntrySurface: "pricing", identityMethod: "email_entry", plan: "plus", billingInterval: "annual", offer: "standard"
      } }] : []);
    if (validSelection) {
      assert.equal(page.querySelector("[data-selected-plan-name]").textContent, "Plus");
      assert.equal(page.querySelector("[data-selected-plan-price]").textContent, "USD $90");
      assert.equal(form.elements.namedItem("plan").value, "plus");
      assert.equal(form.elements.namedItem("email").value, "");
      assert.equal(form.elements.namedItem("emailConfirmation").value, "");
      assert.equal(form.elements.namedItem("terms").checked, false);
      assert.equal(form.elements.namedItem("digitalDelivery").checked, false);
      assert.equal(page.querySelector("[data-purchase-flow-panel]").hidden, true);
      assert.equal(page.querySelector("[data-purchase-message]").hidden, true, "empty status feedback must not render a blank bar");
      assert.ok(!h.sequence.some((entry) => entry[0] === "remember"));
    }
  });
}
