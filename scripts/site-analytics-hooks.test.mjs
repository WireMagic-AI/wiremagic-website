/**
 * @file site-analytics-hooks.test — Executable website analytics hook tests
 * @module website/scripts
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const siteJs = await readFile(resolve(ROOT, "assets/site.js"), "utf8");
const DISCLOSURE = Object.freeze({
  version: "2026-08-04.v1",
  termsAccepted: true,
  refundPolicyAccepted: true,
  immediateDeliveryRequested: true
});

test("purchase checkout executes durable-success analytics before redirect", async () => {
  const sequence = [];
  const runPurchaseCheckout = compileFunctions(
    ["runPurchaseCheckout"],
    {
      billingJson: async (path, payload) => {
        sequence.push(["billing", path, payload]);
        return path.endsWith("/start")
          ? { purchaseIntentId: "purchase_test_1" }
          : { url: "https://checkout.stripe.com/c/pay/test" };
      },
      rememberPurchase: (value) => sequence.push(["remember", value]),
      analytics: {
        track: (eventName, properties) => sequence.push(["track", eventName, properties]),
        flush: () => sequence.push(["flush"])
      },
      purchasePlanAnalyticsProperties: ({ plan, interval }) => ({
        plan,
        billingInterval: interval
      }),
      billingError: (code) => Object.assign(new Error(code), { code }),
      isStripeCheckoutUrl: (value) => value.startsWith("https://checkout.stripe.com/"),
      window: {
        location: { assign: (url) => sequence.push(["assign", url]) }
      }
    }
  ).runPurchaseCheckout;

  await runPurchaseCheckout({
    plan: "plus",
    interval: "annual",
    email: "person@example.com",
    emailConfirmation: "person@example.com",
    disclosure: DISCLOSURE,
    handoffToken: "handoff_test"
  });

  assert.deepEqual(
    sequence.map((entry) => entry[0] === "track" ? `${entry[0]}:${entry[1]}` : entry[0]),
    [
      "billing",
      "remember",
      "track:website.purchase_form_accepted",
      "billing",
      "track:website.checkout_redirected",
      "flush",
      "assign"
    ]
  );
  assert.equal(sequence[0][1], "/billing/purchase/start");
  assert.deepEqual(sequence[0][2].disclosure, DISCLOSURE);
  assert.equal(sequence[3][1], "/billing/checkout/session");
});

test("purchase start and checkout failures emit bounded stage diagnostics", async () => {
  async function runWithBilling(billingJson) {
    const tracks = [];
    const assigned = [];
    const hooks = compileFunctions(
      ["runPurchaseCheckout", "trackPurchaseFlowFailure", "isStripeCheckoutUrl"],
      {
        billingJson,
        rememberPurchase: () => undefined,
        analytics: {
          track: (eventName, properties) => tracks.push({ eventName, properties }),
          flush: () => undefined
        },
        purchasePlanAnalyticsProperties: ({ plan, interval }) => ({
          plan,
          billingInterval: interval
        }),
        analyticsFailureCategory: (error) =>
          error?.code === "billing_network_error" ? "network" : "provider",
        billingError: (code) => Object.assign(new Error(code), { code }),
        window: { location: { assign: (url) => assigned.push(url) } }
      }
    );
    await assert.rejects(
      hooks.runPurchaseCheckout({
        plan: "plus",
        interval: "annual",
        email: "person@example.com",
        emailConfirmation: "person@example.com",
        disclosure: DISCLOSURE
      })
    );
    return { assigned, tracks };
  }

  const startError = Object.assign(new Error("offline"), {
    code: "billing_network_error",
    privateDetail: "must-not-be-sent"
  });
  const startResult = await runWithBilling(async () => {
    throw startError;
  });
  assert.deepEqual(startResult.assigned, []);
  assert.deepEqual(startResult.tracks, [
    {
      eventName: "website.purchase_flow_failed",
      properties: {
        failureStage: "purchase_start",
        failureCategory: "network",
        plan: "plus",
        billingInterval: "annual"
      }
    }
  ]);

  for (const invalidUrl of [
    "https://example.com/not-stripe",
    "http://checkout.stripe.com/c/pay/test",
    "://malformed-private-target"
  ]) {
    let call = 0;
    const checkoutResult = await runWithBilling(async () => {
      call += 1;
      return call === 1 ? { purchaseIntentId: "purchase_test_2" } : { url: invalidUrl };
    });
    assert.deepEqual(checkoutResult.assigned, []);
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
    assert.doesNotMatch(JSON.stringify(checkoutResult.tracks), /example\.com|stripe\.com|malformed/u);
  }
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
    { platform: "windows", architecture: "x64" }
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

function compileFunctions(names, bindings = {}) {
  const bindingNames = Object.keys(bindings);
  const source = names.map(extractFunction).join("\n");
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
