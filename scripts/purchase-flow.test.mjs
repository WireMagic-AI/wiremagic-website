import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const fixture = JSON.parse(await fs.readFile(new URL("./fixtures/acquisition-contract.json", import.meta.url)));
const sources = await Promise.all(["purchase-pricing", "purchase-flow"].map((name) =>
  fs.readFile(new URL(`../assets/${name}.js`, import.meta.url), "utf8")));
const copy = (value) => JSON.parse(JSON.stringify(value));
const error = (code = "billing_network_error", status = 0) => Object.assign(new Error(code), { code, status });
const none = () => error("billing_auth_required", 401);
const startResult = (id = fixture.ready.purchaseIntentId) => ({
  ok: true, status: "ready_for_checkout", purchaseIntentId: id, expiresAt: fixture.ready.expiresAt
});
const checkoutResult = { ok: true, url: "https://checkout.stripe.com/c/pay/cs_test_attempt" };

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function setup(config = {}) {
  class Clock extends Date {
    static now() { return Date.parse(config.now ?? "2026-09-20T00:00:00.000Z"); }
  }
  const context = vm.createContext({ URL, URLSearchParams, Date: Clock });
  sources.forEach((source) => vm.runInContext(source, context));
  const pricing = context.WireMagicPurchasePricing;
  const calls = [];
  const accepted = [];
  const redirected = [];
  const failures = [];
  const abandoned = [];
  const states = [];
  const queues = {
    current: config.current ?? [none()],
    start: config.start ?? [startResult()],
    checkout: config.checkout ?? [checkoutResult],
    abandon: config.abandon ?? [{ ok: true, status: "expired" }]
  };
  const request = (kind) => async (body) => {
    calls.push({ kind, ...(body ? { body: copy(body) } : {}) });
    assert.ok(queues[kind].length, `Unexpected ${kind} request`);
    const next = queues[kind].shift();
    if (next instanceof Error) throw next;
    return await next;
  };
  const controller = context.WireMagicPurchaseFlow.createController({
    pricing,
    entryMode: config.entryMode,
    requestCurrent: request("current"),
    requestStart: request("start"),
    requestCheckout: request("checkout"),
    requestAbandon: request("abandon"),
    onAbandoned: () => abandoned.push(true),
    onState: (state) => states.push(state),
    onAccepted: (snapshot, intent) => accepted.push({ snapshot, intent }),
    onRedirect: (url, snapshot) => redirected.push({ url, snapshot }),
    onFailure: (stage, snapshot, failure) => failures.push({ stage, snapshot, failure })
  });
  const payload = (selection = {}) => ({
    selection: copy(pricing.makeSelection({ plan: "plus", interval: "monthly", ...selection })),
    email: "maker@example.com",
    emailConfirmation: "maker@example.com",
    disclosure: {
      version: pricing.disclosure,
      termsAccepted: true,
      refundPolicyAccepted: true,
      immediateDeliveryRequested: true
    }
  });
  return { controller, payload, pricing, calls, accepted, redirected, failures, abandoned, states };
}

function callKinds(harness) { return harness.calls.map(({ kind }) => kind); }

for (const frozen of ["intro", "addon", "classic"]) {
  test(`changing plan expires only a recovered unpaid ${frozen} Checkout, then requires a new choice`, async () => {
    const h = setup({ current: [fixture[frozen], { ...fixture[frozen], status: "expired" }] });
    await h.controller.bootstrap();
    assert.equal(h.controller.getState().canChangePlan, true);
    const state = await h.controller.changePlan();
    assert.deepEqual(callKinds(h), ["current", "abandon", "current"]);
    assert.equal(state.phase, "terminal");
    assert.equal(state.current.status, "expired");
    assert.equal(h.abandoned.length, 1);
    assert.equal(h.redirected.length, 0);
    assert.equal(state.canSubmit, false);
  });
}

test("a failed change keeps the original Checkout recoverable", async () => {
  const h = setup({ current: [fixture.intro, fixture.intro], abandon: [error("billing_checkout_change_unknown", 503)] });
  await h.controller.bootstrap();
  const state = await h.controller.changePlan();
  assert.equal(state.phase, "recoverable");
  assert.equal(state.canResume, true);
  assert.equal(state.canChangePlan, true);
  assert.equal(h.abandoned.length, 0);
  assert.deepEqual(callKinds(h), ["current", "abandon", "current"]);
});

test("successful confirmation sends only allowed start/session fields and emits ordered analytics once", async () => {
  const h = setup();
  await h.controller.bootstrap();
  const payload = h.payload({ subscriptionKind: "classic_addon", offer: "standard" });
  const state = await h.controller.submit(payload);
  assert.equal(state.phase, "redirecting");
  assert.deepEqual(callKinds(h), ["current", "start", "checkout"]);
  assert.deepEqual(h.calls[1].body, {
    plan: "plus", interval: "monthly", email: "maker@example.com",
    emailConfirmation: "maker@example.com", disclosure: payload.disclosure
  });
  assert.deepEqual(h.calls[2].body, {
    plan: "plus", interval: "monthly", subscriptionKind: "classic_addon",
    pricing: { catalog: "2026-09-20.v1", offer: "standard" }
  });
  assert.equal(h.accepted.length, 1);
  assert.equal(h.redirected.length, 1);
  assert.equal(h.accepted[0].snapshot, h.redirected[0].snapshot);
  assert.equal(h.failures.length, 0);
  await h.controller.submit(payload);
  await h.controller.resume();
  await h.controller.retry();
  assert.equal(h.calls.length, 3);
});

test("Signature binds new consent, no recurring details and no legacy discount", async () => {
  const h = setup();
  await h.controller.bootstrap();
  const payload = h.payload({ plan: "signature", interval: null, subscriptionKind: null });
  const version = "2026-12-15.signature.v1";
  await h.controller.submit(payload);
  assert.equal(h.calls.length, 1, "legacy disclosure cannot confirm Signature");
  payload.disclosure.version = version;
  await h.controller.submit(payload);
  assert.equal(h.calls[1].body.plan, "classic");
  assert.equal(h.calls[1].body.disclosure.version, version);
  assert.ok(!("interval" in h.calls[1].body));
  assert.deepEqual(h.calls[2].body, {
    plan: "classic", pricing: { catalog: version, offer: "standard" }
  });
});

test("a new consent never starts the legacy Classic flow", async () => {
  const h = setup();
  await h.controller.bootstrap();
  await h.controller.submit(h.payload({ plan: "classic", interval: null, subscriptionKind: null }));
  assert.equal(h.calls.length, 1);
});

test("in-flight form edits, a second click, and bootstrap cannot change a frozen attempt", async () => {
  const start = deferred();
  const checkout = deferred();
  const h = setup({ start: [start.promise], checkout: [checkout.promise] });
  await h.controller.bootstrap();
  const payload = h.payload();
  const pending = h.controller.submit(payload);
  assert.equal(h.controller.getState().phase, "starting");
  payload.email = "changed@example.com";
  payload.selection.offer = "plus_intro";
  payload.disclosure.termsAccepted = false;
  await h.controller.submit(payload);
  await h.controller.bootstrap();
  await h.controller.reconfirm();
  assert.deepEqual(callKinds(h), ["current", "start"]);
  start.resolve(startResult());
  await new Promise(setImmediate);
  assert.equal(h.controller.getState().phase, "opening");
  assert.equal(h.calls[2].body.pricing.offer, "standard");
  assert.equal(h.controller.getState().snapshot.email, "maker@example.com");
  assert.equal(h.controller.getState().snapshot.disclosure.termsAccepted, true);
  assert.ok(Object.isFrozen(h.controller.getState().snapshot.selection));
  assert.ok(Object.isFrozen(h.controller.getState().snapshot.disclosure));
  checkout.resolve(checkoutResult);
  await pending;
  assert.equal(h.redirected[0].snapshot.selection.offer, "standard");
});

test("lost start response reconciles ready before allowing explicit email revalidation", async () => {
  const h = setup({ current: [none(), fixture.ready], start: [error(), startResult()] });
  await h.controller.bootstrap();
  await h.controller.submit(h.payload());
  assert.deepEqual(callKinds(h), ["current", "start", "current"]);
  assert.equal(h.controller.getState().phase, "reconfirm");
  assert.equal(h.accepted.length, 0);
  await h.controller.submit(h.payload());
  await h.controller.resume();
  await h.controller.retry();
  assert.equal(h.calls.length, 3);
  h.controller.reconfirm();
  const next = h.payload({ offer: "standard" });
  next.email = next.emailConfirmation = "confirmed-again@example.com";
  await h.controller.submit(next);
  assert.deepEqual(callKinds(h), ["current", "start", "current", "start", "checkout"]);
  assert.equal(h.calls[3].body.email, "confirmed-again@example.com");
  assert.equal(h.accepted.length, 1);
});

test("a malformed successful start response reconciles instead of assuming the attempted identity", async () => {
  const h = setup({ current: [none(), fixture.ready], start: [{ ok: true }] });
  await h.controller.bootstrap();
  await h.controller.submit(h.payload());
  assert.equal(h.controller.getState().phase, "reconfirm");
  assert.equal(h.failures[0].failure.code, "billing_purchase_invalid_response");
  assert.deepEqual(callKinds(h), ["current", "start", "current"]);
});

test("fresh ready/null status always collects a fresh confirmation and calls start", async () => {
  const h = setup({ current: [fixture.ready] });
  await h.controller.bootstrap();
  assert.equal(h.controller.getState().phase, "new");
  assert.equal(h.controller.getState().snapshot, null);
  await h.controller.retry();
  assert.equal(h.calls.length, 1);
  await h.controller.submit(h.payload());
  assert.deepEqual(callKinds(h), ["current", "start", "checkout"]);
});

test("known start with a failed session explicitly resumes only that session without repeating accepted analytics", async () => {
  const h = setup({ current: [none(), fixture.ready], checkout: [error(), checkoutResult] });
  await h.controller.bootstrap();
  await h.controller.submit(h.payload());
  assert.equal(h.controller.getState().phase, "ready");
  assert.equal(h.controller.getState().canResume, true);
  const original = h.controller.getState().snapshot;
  await h.controller.submit(h.payload({ offer: "standard" }));
  assert.equal(h.calls.length, 4);
  await h.controller.resume();
  assert.deepEqual(callKinds(h), ["current", "start", "checkout", "current", "checkout"]);
  assert.deepEqual(h.calls[2].body, h.calls[4].body);
  assert.equal(h.accepted.length, 1);
  assert.equal(h.redirected[0].snapshot, original);
});

test("checking a known ready intent only reads status and never creates or redirects", async () => {
  const h = setup({ current: [none(), fixture.ready, fixture.ready], checkout: [error()] });
  await h.controller.bootstrap();
  await h.controller.submit(h.payload());
  assert.equal(h.controller.getState().phase, "ready");
  const original = h.controller.getState().snapshot;
  await h.controller.retry();
  assert.deepEqual(callKinds(h), ["current", "start", "checkout", "current", "current"]);
  assert.equal(h.controller.getState().phase, "ready");
  assert.equal(h.controller.getState().snapshot, original);
  assert.equal(h.controller.getState().canResume, true);
  assert.equal(h.accepted.length, 1);
  assert.equal(h.redirected.length, 0);
});

for (const result of [
  error(), null, { ok: true }, { ok: false, url: checkoutResult.url },
  { ok: true, url: "http://checkout.stripe.com/c/pay/id" },
  { ok: true, url: "https://checkout.stripe.com.evil.example/c/pay/id" },
  { ok: true, url: "https://checkout.stripe.com:444/c/pay/id" },
  { ok: true, url: "https://user@checkout.stripe.com/c/pay/id" },
  { ok: true, url: "javascript:alert(1)" }
]) {
  test(`lost or invalid checkout response reconciles and needs explicit resume: ${result?.url ?? String(result)}`, async () => {
    const standard = { ...fixture.intro, pricing: { ...fixture.intro.pricing, offer: "standard", amountOff: 0, firstChargeAmount: 900 } };
    const h = setup({ current: [none(), standard], checkout: [result, checkoutResult] });
    await h.controller.bootstrap();
    await h.controller.submit(h.payload());
    assert.equal(h.controller.getState().phase, "recoverable");
    assert.equal(h.redirected.length, 0);
    assert.deepEqual(callKinds(h), ["current", "start", "checkout", "current"]);
    await h.controller.submit(h.payload({ offer: "standard" }));
    assert.equal(h.calls.length, 4);
    await h.controller.resume();
    assert.deepEqual(h.calls[4].body, h.calls[2].body);
    assert.equal(h.accepted.length, 1);
    assert.equal(h.redirected.length, 1);
  });
}

test("unknown reconciliation remains blocked; later same-intent ready permits explicit session-only resume", async () => {
  const h = setup({ current: [none(), error(), fixture.ready], checkout: [error(), checkoutResult] });
  await h.controller.bootstrap();
  await h.controller.submit(h.payload());
  assert.equal(h.controller.getState().phase, "blocked");
  const frozen = h.controller.getState().snapshot;
  h.controller.reconfirm();
  await h.controller.submit(h.payload({ offer: "standard" }));
  assert.equal(h.controller.getState().snapshot, frozen);
  await h.controller.retry();
  assert.equal(h.controller.getState().phase, "ready");
  await h.controller.resume();
  assert.equal(h.calls.filter(({ kind }) => kind === "start").length, 1);
  assert.equal(h.redirected[0].snapshot, frozen);
});

for (const offer of ["intro", "addon"]) {
  for (const status of ["processing", "email_pending", "active", "failed", "expired", "canceled", "refunded"]) {
    test(`ambiguous ${offer} start drops attempted identity and quote when server returns unquoted ${status}`, async () => {
      const serverCurrent = {
        ...fixture.ready, purchaseIntentId: "bpint_other_browser_intent",
        plan: "studio", interval: "annual", status
      };
      const h = setup({ current: [none(), serverCurrent], start: [error()] });
      await h.controller.bootstrap();
      const payload = h.payload(offer === "addon"
        ? { subscriptionKind: "classic_addon", offer: "standard" } : {});
      payload.handoffToken = "wm_handoff_validOpaqueToken0123456789";
      await h.controller.submit(payload);
      const state = h.controller.getState();
      assert.equal(state.phase, ["processing", "email_pending"].includes(status) ? "processing" : "terminal");
      assert.equal(state.snapshot, null, "no attempted email, handoff, or price remains authoritative");
      assert.equal(state.current.pricing, null);
      assert.equal(state.current.selection, null);
      assert.equal(state.current.purchaseIntentId, serverCurrent.purchaseIntentId);
      assert.equal(state.current.plan, "studio");
      assert.equal(state.canResume, false);
      await h.controller.resume();
      await h.controller.submit(h.payload());
      assert.deepEqual(callKinds(h), ["current", "start", "current"]);
      assert.equal(h.accepted.length, 0);
      assert.equal(h.redirected.length, 0);
    });
  }
}

for (const serverCurrent of [fixture.intro, fixture.processing, fixture.active]) {
  test(`same-intent ${serverCurrent.status} replaces a known local confirmation with only the server choice`, async () => {
    const h = setup({ current: [none(), serverCurrent], checkout: [error()] });
    await h.controller.bootstrap();
    const payload = h.payload();
    payload.handoffToken = "wm_handoff_validOpaqueToken0123456789";
    await h.controller.submit(payload);
    const state = h.controller.getState();
    assert.deepEqual(Object.keys(state.snapshot).sort(), ["recovered", "selection"]);
    assert.equal(state.snapshot.recovered, true);
    assert.equal(state.snapshot.selection.offer, "plus_intro");
    assert.equal(state.snapshot.email, undefined);
    assert.equal(state.snapshot.disclosure, undefined);
    assert.equal(state.snapshot.handoffToken, undefined);
    assert.deepEqual(callKinds(h), ["current", "start", "checkout", "current"]);
    assert.equal(h.redirected.length, 0);
  });
}

for (const code of ["billing_intro_offer_not_eligible", "billing_offer_expired", "billing_price_confirmation_required"]) {
  test(`${code} requires an explicit new confirmation and never falls back to full price`, async () => {
    const h = setup({
      current: [none(), fixture.ready], start: [startResult(), startResult()],
      checkout: [error(code, 409), checkoutResult]
    });
    await h.controller.bootstrap();
    await h.controller.submit(h.payload());
    assert.equal(h.controller.getState().phase, "reconfirm");
    assert.equal(h.controller.getState().error.code, code);
    await h.controller.retry();
    await h.controller.submit(h.payload({ offer: "standard" }));
    assert.deepEqual(callKinds(h), ["current", "start", "checkout", "current"]);
    h.controller.reconfirm();
    await h.controller.submit(h.payload({ offer: "standard" }));
    assert.equal(h.calls[4].kind, "start");
    assert.equal(h.calls[5].body.pricing.offer, "standard");
    assert.equal(h.accepted.length, 1, "backend may reuse the same unbound logical intent");
  });
}

test("a bound checkout takes priority over offer rejection and keeps its frozen offer", async () => {
  const h = setup({
    current: [none(), fixture.intro], checkout: [error("billing_offer_expired", 409), checkoutResult]
  });
  await h.controller.bootstrap();
  await h.controller.submit(h.payload());
  assert.equal(h.controller.getState().phase, "recoverable");
  assert.equal(h.controller.getState().canReconfirm, false);
  await h.controller.resume();
  assert.equal(h.calls[4].body.pricing.offer, "plus_intro");
});

for (const code of ["billing_pricing_not_configured", "billing_intro_upgrade_unavailable", "billing_purchase_in_progress", "billing_subscription_checkout_in_progress"]) {
  test(`${code} with no recoverable current checkout stays closed without looping start`, async () => {
    const h = setup({ current: [none(), fixture.ready, none()], start: [error(code, 409)] });
    await h.controller.bootstrap();
    await h.controller.submit(h.payload());
    assert.equal(h.controller.getState().phase, "blocked");
    h.controller.reconfirm();
    await h.controller.retry();
    assert.equal(h.controller.getState().phase, "blocked");
    await h.controller.submit(h.payload());
    assert.deepEqual(callKinds(h), ["current", "start", "current", "current"]);
  });
}

test("cross-tab bound conflict adopts only server-frozen choice without the newly entered email", async () => {
  const h = setup({ current: [none(), fixture.addon], start: [error("billing_purchase_in_progress", 409)] });
  await h.controller.bootstrap();
  await h.controller.submit(h.payload());
  const state = h.controller.getState();
  assert.equal(state.phase, "recoverable");
  assert.equal(state.snapshot.email, undefined);
  assert.equal(state.snapshot.recovered, true);
  assert.equal(state.snapshot.selection.plan, "studio");
  await h.controller.resume();
  assert.equal(h.calls[3].body.subscriptionKind, "classic_addon");
  assert.equal(h.accepted.length, 0);
});

test("bound bootstrap including cancel-page use never redirects automatically or calls start", async () => {
  const h = setup({ current: [fixture.intro, fixture.intro] });
  await h.controller.bootstrap();
  assert.equal(h.controller.getState().phase, "recoverable");
  assert.equal(h.controller.getState().snapshot.email, undefined);
  await h.controller.retry();
  assert.deepEqual(callKinds(h), ["current", "current"]);
  assert.equal(h.redirected.length, 0);
  await h.controller.resume();
  assert.deepEqual(callKinds(h), ["current", "current", "checkout"]);
  assert.equal(h.accepted.length, 0);
});

test("processing queries to active instead of treating return/cancel as unpaid", async () => {
  const h = setup({ current: [fixture.processing, fixture.active] });
  await h.controller.bootstrap();
  assert.equal(h.controller.getState().phase, "processing");
  await h.controller.submit(h.payload());
  await h.controller.resume();
  h.controller.reconfirm();
  assert.equal(h.calls.length, 1);
  await h.controller.retry();
  assert.equal(h.controller.getState().phase, "terminal");
  assert.equal(h.controller.getState().current.status, "active");
  assert.equal(h.controller.getState().canSubmit, false);
  h.controller.reconfirm();
  assert.equal(h.controller.getState().phase, "new");
  assert.equal(h.calls.length, 2);
});

for (const status of ["failed", "expired", "canceled", "refunded", "active"]) {
  test(`verified ${status} terminal requires deliberate reconfirm before starting again`, async () => {
    const h = setup({ current: [{ ...fixture.active, status }] });
    await h.controller.bootstrap();
    assert.equal(h.controller.getState().phase, "terminal");
    await h.controller.submit(h.payload());
    assert.equal(h.calls.length, 1);
    h.controller.reconfirm();
    await h.controller.submit(h.payload());
    assert.deepEqual(callKinds(h), ["current", "start", "checkout"]);
  });
}

for (const initialError of [none(), error("billing_purchase_session_invalid", 401)]) {
  test(`only specified 401 permits a new confirmation: ${initialError.code}`, async () => {
    const h = setup({ current: [initialError] });
    await h.controller.bootstrap();
    assert.equal(h.controller.getState().phase, "new");
  });
}

for (const initialError of [error("billing_auth_required", 404), error("billing_not_found", 404),
  error("billing_unknown", 401), error("billing_purchase_session_invalid", 503), error()]) {
  test(`unknown status cannot be interpreted as no order: ${initialError.code}/${initialError.status}`, async () => {
    const h = setup({ current: [initialError] });
    await h.controller.bootstrap();
    assert.equal(h.controller.getState().phase, "blocked");
    h.controller.reconfirm();
    await h.controller.submit(h.payload());
    assert.deepEqual(callKinds(h), ["current"]);
  });
}

test("late bootstrap results cannot replace a newer terminal state", async () => {
  const first = deferred();
  const second = deferred();
  const h = setup({ current: [first.promise, second.promise] });
  const a = h.controller.bootstrap();
  const b = h.controller.bootstrap();
  second.resolve(fixture.active);
  await b;
  first.resolve(fixture.ready);
  await a;
  assert.equal(h.controller.getState().phase, "terminal");
  assert.equal(h.states.at(-1).current.status, "active");
});

test("late bootstrap cannot replace a newer submitted confirmation", async () => {
  const earlier = deferred();
  const start = deferred();
  const h = setup({ current: [earlier.promise, none()], start: [start.promise] });
  const stale = h.controller.bootstrap();
  await h.controller.bootstrap();
  const submitted = h.controller.submit(h.payload());
  earlier.resolve(fixture.active);
  await stale;
  assert.equal(h.controller.getState().phase, "starting");
  start.resolve(startResult());
  await submitted;
  assert.equal(h.controller.getState().phase, "redirecting");
  assert.equal(h.redirected[0].snapshot.email, "maker@example.com");
});

test("legacy email-pending current cannot create or resume a checkout", async () => {
  const h = setup({ current: [{ ...fixture.ready, status: "email_pending" }] });
  await h.controller.bootstrap();
  assert.equal(h.controller.getState().phase, "processing");
  assert.equal(h.controller.getState().current.status, "email_pending");
  await h.controller.resume();
  h.controller.reconfirm();
  await h.controller.submit(h.payload());
  assert.deepEqual(callKinds(h), ["current"]);
});

for (const changed of [
  { ...fixture.ready, purchaseIntentId: "bpint_different_tab" },
  { ...fixture.ready, plan: "studio" }
]) {
  test(`ready status changed by another tab requires new confirmation: ${changed.purchaseIntentId}/${changed.plan}`, async () => {
    const h = setup({ current: [none(), changed], checkout: [error()] });
    await h.controller.bootstrap();
    await h.controller.submit(h.payload());
    assert.equal(h.controller.getState().phase, "reconfirm");
    await h.controller.retry();
    assert.deepEqual(callKinds(h), ["current", "start", "checkout", "current"]);
  });
}

test("a stale failed bootstrap cannot unlock a newer recoverable checkout", async () => {
  const first = deferred();
  const h = setup({ current: [first.promise, fixture.intro] });
  const pending = h.controller.bootstrap();
  await h.controller.bootstrap();
  first.reject(none());
  await pending;
  assert.equal(h.controller.getState().phase, "recoverable");
  assert.equal(h.failures.length, 0);
});

test("dispose suppresses late callbacks and erases sensitive snapshots", async () => {
  const start = deferred();
  const h = setup({ start: [start.promise] });
  await h.controller.bootstrap();
  const pending = h.controller.submit(h.payload());
  const callbacks = h.states.length;
  h.controller.dispose();
  start.resolve(startResult());
  await pending;
  assert.equal(h.states.length, callbacks);
  assert.equal(h.controller.getState().snapshot, null);
  assert.equal(h.accepted.length, 0);
  assert.equal(h.redirected.length, 0);
  assert.deepEqual(callKinds(h), ["current", "start"]);
});

test("invalid consent, selection, email, catalog, or handoff never crosses the request boundary", async () => {
  const modifications = [
    ["new", (p) => { p.disclosure.termsAccepted = false; }],
    ["new", (p) => { p.disclosure.version = "2026-08-04.v1"; }],
    ["reconfirm", (p) => { p.selection.catalog = "unknown"; }],
    ["reconfirm", (p) => { p.selection.plan = "unknown"; }],
    ["reconfirm", (p) => { p.selection.interval = "weekly"; }],
    ["new", (p) => { p.emailConfirmation = "different@example.com"; }],
    ["new", (p) => { p.email = p.emailConfirmation = "not email"; }],
    ["new", (p) => { p.handoffToken = "arbitrary-token"; }]
  ];
  for (const [phase, change] of modifications) {
    const h = setup();
    await h.controller.bootstrap();
    const payload = h.payload();
    change(payload);
    await h.controller.submit(payload);
    assert.equal(h.controller.getState().phase, phase);
    assert.equal(h.controller.getState().snapshot, null);
    assert.deepEqual(callKinds(h), ["current"]);
    assert.equal(h.failures[0].stage, "form_validation");
  }
});

test("a stale introductory selection cannot create a checkout even before its original cutoff", async () => {
  const clock = { now: "2026-12-31T23:59:59.000Z" };
  const h = setup(clock);
  await h.controller.bootstrap();
  const payload = h.payload();
  payload.selection.offer = "plus_intro";
  await h.controller.submit(payload);
  const state = h.controller.getState();
  assert.equal(state.phase, "reconfirm");
  assert.equal(state.error.code, "billing_offer_expired");
  assert.equal(state.canReconfirm, true);
  assert.equal(state.canSubmit, false);
  assert.equal(state.snapshot, null);
  await h.controller.submit(payload);
  await h.controller.retry();
  assert.deepEqual(callKinds(h), ["current"]);
  assert.equal(h.accepted.length, 0);
  assert.equal(h.redirected.length, 0);
  h.controller.reconfirm();
  assert.equal(h.controller.getState().phase, "new");
  assert.deepEqual(callKinds(h), ["current"]);
});

test("a frozen introduction can resume after campaign cutoff, while a fresh expired introduction cannot start", async () => {
  const h = setup({ current: [fixture.intro], now: "2027-01-01T01:00:00Z" });
  await h.controller.bootstrap();
  await h.controller.resume();
  assert.equal(h.calls[1].body.pricing.offer, "plus_intro");
  const fresh = setup({ now: "2027-01-01T01:00:00Z" });
  await fresh.controller.bootstrap();
  const payload = fresh.payload({ offer: "standard" });
  payload.selection.offer = "plus_intro";
  await fresh.controller.submit(payload);
  assert.equal(fresh.controller.getState().error.code, "billing_offer_expired");
  assert.deepEqual(callKinds(fresh), ["current"]);
});

test("invalid frozen pricing cannot unlock resume or fresh purchase", async () => {
  const invalid = copy(fixture.intro);
  invalid.pricing.firstChargeAmount = 1;
  const h = setup({ current: [invalid] });
  await h.controller.bootstrap();
  assert.equal(h.controller.getState().phase, "blocked");
  await h.controller.submit(h.payload());
  await h.controller.resume();
  assert.deepEqual(callKinds(h), ["current"]);
});

test("no-auth after an ambiguous mutation requires explicit confirmation without a no-charge claim", async () => {
  const h = setup({ current: [none(), none()], checkout: [error()] });
  await h.controller.bootstrap();
  await h.controller.submit(h.payload());
  assert.equal(h.controller.getState().phase, "reconfirm");
  assert.equal(h.controller.getState().snapshot.selection.offer, "standard");
  assert.equal(h.controller.getState().canSubmit, false);
  assert.equal(h.controller.getState().error.code, "billing_network_error");
  assert.deepEqual(callKinds(h), ["current", "start", "checkout", "current"]);
});

for (const status of ["active", "refunded", "failed", "expired", "canceled"]) {
  for (const entryMode of ["new_purchase", "status"]) {
    test(`${entryMode} handles an initial validated ${status} without automatic writes`, async () => {
      const h = setup({ entryMode, current: [{ ...fixture.active, status }] });
      await h.controller.bootstrap();
      const state = h.controller.getState();
      assert.equal(state.phase, entryMode === "new_purchase" ? "new" : "terminal");
      assert.equal(state.canSubmit, entryMode === "new_purchase");
      assert.equal(state.current.status, status, "the terminal response remains authoritative history");
      if (entryMode === "new_purchase") assert.equal(state.snapshot, null);
      await h.controller.resume();
      await h.controller.retry();
      assert.deepEqual(callKinds(h), ["current"]);
      assert.equal(h.accepted.length, 0);
      assert.equal(h.redirected.length, 0);
    });
  }
}

for (const [name, response, phase] of [
  ["processing", fixture.processing, "processing"],
  ["email pending", { ...fixture.ready, status: "email_pending" }, "processing"],
  ["frozen checkout", fixture.intro, "recoverable"],
  ["unknown response", { ok: true }, "blocked"],
  ["unavailable API", error("billing_purchase_server_error", 503), "blocked"],
  ["old catalog", { ...fixture.active, pricing: { ...fixture.active.pricing, catalog: "old" } }, "blocked"]
]) {
  test(`new purchase entry preserves ${name} protection and cannot regain the terminal exception`, async () => {
    const h = setup({ entryMode: "new_purchase", current: [response, fixture.active] });
    await h.controller.bootstrap();
    assert.equal(h.controller.getState().phase, phase);
    assert.equal(h.controller.getState().canSubmit, false);
    await h.controller.submit(h.payload());
    assert.deepEqual(callKinds(h), ["current"]);
    await h.controller.retry();
    assert.equal(h.controller.getState().phase, "terminal");
    assert.equal(h.controller.getState().canSubmit, false);
    assert.deepEqual(callKinds(h), ["current", "current"]);
  });
}

test("unknown entry modes keep terminal recovery as the safe default", async () => {
  const h = setup({ entryMode: "unexpected", current: [fixture.active] });
  await h.controller.bootstrap();
  assert.equal(h.controller.getState().phase, "terminal");
  assert.equal(h.controller.getState().canSubmit, false);
});

test("a superseding bootstrap cannot inherit a stale first request's terminal-entry permission", async () => {
  const first = deferred();
  const h = setup({ entryMode: "new_purchase", current: [first.promise, fixture.active] });
  const firstRead = h.controller.bootstrap();
  await h.controller.bootstrap();
  assert.equal(h.controller.getState().phase, "terminal");
  first.resolve(fixture.active);
  await firstRead;
  assert.equal(h.controller.getState().phase, "terminal");
  assert.equal(h.controller.getState().canSubmit, false);
  assert.deepEqual(callKinds(h), ["current", "current"]);
});

for (const stage of ["start", "checkout"]) {
  test(`a ${stage} failure after fresh confirmation cannot use the initial terminal-entry exception`, async () => {
    const h = setup({ entryMode: "new_purchase", current: [fixture.active, fixture.active],
      ...(stage === "start" ? { start: [error()] } : { checkout: [error()] }) });
    await h.controller.bootstrap();
    await h.controller.submit(h.payload({ interval: "annual", offer: "standard" }));
    assert.equal(h.controller.getState().phase, "terminal");
    assert.equal(h.controller.getState().canSubmit, false);
    assert.deepEqual(callKinds(h), stage === "start"
      ? ["current", "start", "current"] : ["current", "start", "checkout", "current"]);
  });
}

test("fresh confirmation clears historical pricing before starting and creates only the newly confirmed purchase", async () => {
  const start = deferred();
  const checkout = deferred();
  const oldPro = { ...fixture.active, plan: "studio", interval: "annual", pricing: {
    ...fixture.active.pricing, offer: "standard", unitAmount: 19000, amountOff: 0, firstChargeAmount: 19000
  } };
  const h = setup({ entryMode: "new_purchase", current: [oldPro], start: [start.promise], checkout: [checkout.promise] });
  await h.controller.bootstrap();
  const payload = h.payload({ interval: "annual", offer: "standard" });
  const incomplete = copy(payload);
  incomplete.disclosure.termsAccepted = false;
  await h.controller.submit(incomplete);
  assert.equal(h.controller.getState().phase, "new");
  assert.equal(h.controller.getState().snapshot, null);
  assert.deepEqual(callKinds(h), ["current"]);
  const submit = h.controller.submit(payload);
  assert.equal(h.controller.getState().phase, "starting");
  assert.equal(h.controller.getState().current, null);
  assert.equal(h.controller.getState().snapshot.selection.plan, "plus");
  await h.controller.submit(payload);
  start.resolve(startResult());
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.controller.getState().phase, "opening");
  assert.equal(h.controller.getState().current.selection, null);
  assert.equal(h.controller.getState().snapshot.selection.plan, "plus");
  checkout.resolve(checkoutResult);
  await submit;
  assert.deepEqual(callKinds(h), ["current", "start", "checkout"]);
  assert.equal(h.calls[1].body.plan, "plus");
  assert.equal(h.calls[1].body.interval, "annual");
  assert.equal(h.calls[2].body.plan, "plus");
  assert.equal(h.calls[2].body.interval, "annual");
  assert.equal(h.accepted.length, 1);
  assert.equal(h.redirected.length, 1);
});

test("a different tab's in-progress conflict after terminal bootstrap still blocks a new checkout", async () => {
  const h = setup({ entryMode: "new_purchase", current: [fixture.active, fixture.processing],
    start: [error("billing_purchase_in_progress", 409)] });
  await h.controller.bootstrap();
  await h.controller.submit(h.payload({ interval: "annual", offer: "standard" }));
  assert.equal(h.controller.getState().phase, "processing");
  assert.equal(h.controller.getState().canSubmit, false);
  assert.deepEqual(callKinds(h), ["current", "start", "current"]);
});
