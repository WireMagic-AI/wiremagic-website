import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

await import("../assets/purchase-pricing.js");
const pricing = globalThis.WireMagicPurchasePricing;
const fixtures = JSON.parse(await readFile(new URL("./fixtures/acquisition-contract.json", import.meta.url), "utf8"));
const beforeCutoff = Date.parse("2026-12-31T23:59:59.999Z");
const cutoff = Date.parse("2027-01-01T00:00:00.000Z");
const expectedError = { code: "billing_price_confirmation_required" };
const statusError = { code: "billing_current_status_invalid" };

test("direct entry defaults to regular monthly Plus and aliases use the internal Pro plan", () => {
  assert.deepEqual(pricing.fromSearch("", beforeCutoff), {
    plan: "plus", interval: "monthly", subscriptionKind: "standard", offer: "standard",
    catalog: fixtures.contract.catalog
  });
  assert.deepEqual(pricing.fromSearch("?plan=pro", beforeCutoff), pricing.fromSearch("?plan=studio", beforeCutoff));
  // Classic URLs stay closed. New one-time purchases must explicitly select Signature.
  for (const now of [beforeCutoff, cutoff]) {
    for (const extra of ["", "&offer=standard", "&offer=classic_launch", "&source=welcome&handoff=wm_handoff_0123456789abcdef", "&lang=de"]) {
      assert.throws(() => pricing.fromSearch(`?plan=classic${extra}`, now), expectedError, extra);
    }
    // Nor does a link open the add-on for its owners: there are none.
    for (const plan of ["plus", "pro", "studio"]) {
      for (const interval of ["monthly", "annual"]) {
        assert.throws(() => pricing.fromSearch(`?plan=${plan}&interval=${interval}&subscriptionKind=classic_addon`, now), expectedError);
      }
    }
  }
  assert.equal(pricing.makeSelection({ plan: "classic" }, beforeCutoff).offer, "classic_launch");
  assert.equal(pricing.makeSelection({ plan: "plus", interval: "monthly", subscriptionKind: "classic_addon" }, beforeCutoff).offer, "standard");
  assert.equal(pricing.fromSearch("?plan=plus&interval=monthly", beforeCutoff).offer, "standard");
  for (const time of [beforeCutoff, cutoff - 1, cutoff, cutoff + 1]) {
    for (const search of ["?offer=plus_intro", "?plan=plus&interval=monthly&offer=plus_intro", "?offer=plus_intro&lang=de&handoff=private"]) {
      assert.throws(() => pricing.fromSearch(search, time), {code: "billing_offer_expired"});
    }
  }
  assert.deepEqual(pricing.fromSearch("", beforeCutoff), pricing.makeSelection({}, beforeCutoff));
  assert.equal(pricing.fromSearch("?plan=pro", beforeCutoff).interval,"monthly");
  assert.equal(pricing.disclosure, fixtures.contract.disclosure);
});

test("repeated query choices and explicit invalid combinations never fall back to a purchase", () => {
  const invalidQueries = [
    "?plan=plus&plan=plus", "?plan=plus&pl%61n=classic", "?interval=monthly&interval=annual",
    "?offer=standard&offer=plus_intro", "?subscriptionKind=standard&subscriptionKind=classic_addon",
    "?plan=", "?plan=free", "?plan=Plus", "?interval=", "?interval=yearly",
    "?offer=", "?offer=discount", "?subscriptionKind=", "?subscriptionKind=owner",
    "?plan=classic&interval=annual", "?plan=classic&interval=", "?plan=classic&subscriptionKind=standard",
    "?plan=classic&offer=plus_intro", "?plan=plus&offer=classic_launch",
    "?plan=plus&interval=annual&offer=plus_intro", "?plan=pro&interval=monthly&offer=plus_intro",
    "?plan=plus&interval=monthly&subscriptionKind=classic_addon&offer=plus_intro"
  ];
  invalidQueries.forEach((query) => {
    assert.throws(() => pricing.fromSearch(query, beforeCutoff), expectedError, query);
  });
  // Attribution and handoff parameters do not become purchase terms or payload fields.
  assert.deepEqual(pricing.fromSearch("?plan=plus&utm_source=test&handoffToken=opaque", beforeCutoff),
    pricing.fromSearch("?plan=plus", beforeCutoff));
});

test("the precise campaign cutoff changes defaults but explicit expired offers require reconfirmation", () => {
  const classic = pricing.makeSelection({ plan: "classic" }, beforeCutoff);
  const intro = pricing.parseCurrent(fixtures.intro).selection;
  assert.equal(pricing.makeSelection({ plan: "classic" }, cutoff).offer, "standard");
  assert.equal(pricing.fromSearch("?plan=plus&interval=monthly", cutoff).offer, "standard");
  assert.throws(() => pricing.makeSelection(classic, cutoff), expectedError);
  assert.throws(() => pricing.makeSelection(intro, cutoff), {code: "billing_offer_expired"});
  assert.throws(() => pricing.makeSelection({ plan: "classic", offer: "classic_launch" }, cutoff), expectedError);
  assert.throws(() => pricing.fromSearch("?plan=plus&interval=monthly&offer=plus_intro", cutoff), {code: "billing_offer_expired"});
  assert.deepEqual(pricing.makeSelection(classic, cutoff, true), classic);
  assert.deepEqual(pricing.makeSelection(intro, cutoff, true), intro);
  assert.equal(pricing.describe(intro).firstChargeAmount, 300);
});

test("selection validation rejects malformed catalog, types, and unexpected client pricing", () => {
  const invalidInputs = [
    null, [], "plus", { plan: null }, { interval: null }, { subscriptionKind: null }, { offer: null },
    { plan: "plus", catalog: "old" }, { catalog: null }, { plan: "classic", interval: "monthly" },
    { plan: "classic", subscriptionKind: "classic_addon" }, { price: 1 }, { coupon: "free" }
  ];
  invalidInputs.forEach((input) => assert.throws(() => pricing.makeSelection(input, beforeCutoff), expectedError));
  assert.throws(() => pricing.makeSelection({}, NaN), expectedError);
  assert.throws(() => pricing.makeSelection({}, beforeCutoff, "true"), expectedError);
  assert.ok(Object.isFrozen(pricing.makeSelection({}, beforeCutoff)));
});

const monetaryCases = [
  { input: { plan: "classic", offer: "standard" }, unit: 12900, discount: 0, first: 12900, price: "USD $129" },
  { input: { plan: "classic", offer: "classic_launch" }, unit: 12900, discount: 5000, first: 7900, price: "USD $79" },
  { input: { plan: "plus", interval: "monthly", offer: "standard" }, unit: 900, discount: 0, first: 900, price: "USD $9" },
  { input: { plan: "plus", interval: "monthly", offer: "plus_intro" }, unit: 900, discount: 600, first: 300, price: "USD $3" },
  { input: { plan: "plus", interval: "annual" }, unit: 9000, discount: 0, first: 9000, price: "USD $90" },
  { input: { plan: "pro", interval: "monthly" }, unit: 1900, discount: 0, first: 1900, price: "USD $19" },
  { input: { plan: "pro", interval: "annual" }, unit: 19000, discount: 0, first: 19000, price: "USD $190" },
  { input: { plan: "plus", interval: "monthly", subscriptionKind: "classic_addon" }, unit: 600, discount: 0, first: 600, price: "USD $6" },
  { input: { plan: "plus", interval: "annual", subscriptionKind: "classic_addon" }, unit: 6000, discount: 0, first: 6000, price: "USD $60" },
  { input: { plan: "pro", interval: "monthly", subscriptionKind: "classic_addon" }, unit: 1400, discount: 0, first: 1400, price: "USD $14" },
  { input: { plan: "pro", interval: "annual", subscriptionKind: "classic_addon" }, unit: 14000, discount: 0, first: 14000, price: "USD $140" }
];

for (const { input, unit, discount, first, price } of monetaryCases) {
  test(`display and recovery preserve the exact money for ${JSON.stringify(input)}`, () => {
    const selection = pricing.makeSelection(input, beforeCutoff, input.offer === "plus_intro");
    const copy = pricing.describe(selection);
    assert.equal(copy.unitAmount, unit);
    assert.equal(copy.amountOff, discount);
    assert.equal(copy.firstChargeAmount, first);
    assert.equal(copy.price, price);
    assert.match(copy.summary, /Applicable taxes are shown at checkout/u);
    const frozen = {
      catalog: selection.catalog, offer: selection.offer, currency: "usd",
      unitAmount: unit, amountOff: discount, firstChargeAmount: first,
      expiresAt: fixtures.intro.pricing.expiresAt
    };
    const status = {
      ...fixtures.intro, plan: selection.plan, interval: selection.interval,
      subscriptionKind: selection.subscriptionKind, pricing: frozen
    };
    const current = pricing.parseCurrent(status);
    assert.equal(current.kind, "recoverable");
    assert.deepEqual(current.selection, selection);
    assert.deepEqual(pricing.describe(current.selection, current.pricing), copy);
    assert.ok(Object.isFrozen(current.selection));
    assert.ok(Object.isFrozen(current.pricing));
  });
}

test("annual, introductory, and add-on descriptions disclose the real billing terms", () => {
  const describe = (input) => pricing.describe(pricing.makeSelection(input, beforeCutoff));
  const plusAnnual = describe({ plan: "plus", interval: "annual" });
  assert.equal(plusAnnual.price, "USD $90");
  const proAnnual = describe({ plan: "pro", interval: "annual" });
  for (const [quote, amount] of [[plusAnnual, "$90"],[proAnnual, "$190"]]) {
    assert.equal(quote.cardPrice, amount);
    assert.equal(quote.cardUnit, "/year");
    assert.equal(quote.cardBilling, "Billed yearly");
    assert.equal(quote.billing, "Billed yearly");
    assert.ok(quote.renewal.includes("USD " + amount + "/year"));
    assert.doesNotMatch(JSON.stringify(quote), /\$[0-9]+\.[0-9]|equivalent|approx/);
  }
  const recovered = pricing.parseCurrent(fixtures.intro);
  const intro = pricing.describe(recovered.selection, recovered.pricing);
  assert.equal(intro.cardPrice, "$3");
  assert.equal(intro.cardUnit, "");
  assert.equal(intro.cardBilling, "First month · then USD $9/month");
  const proMonthly = describe({ plan: "pro", interval: "monthly" });
  assert.equal(proMonthly.cardPrice, "$19");
  assert.equal(proMonthly.cardUnit, "/month");
  assert.equal(proMonthly.cardBilling, "Billed monthly");
  assert.match(intro.billing, /First month.*then USD \$9\/month/u);
  assert.match(intro.renewal, /Automatically renews.*Cancel anytime/u);
  assert.match(intro.offerCopy, /never paid for Plus, Pro, or a Classic owner add-on/u);
  assert.match(intro.offerCopy, /Classic license purchase alone does not exclude/u);
  assert.match(intro.offerCopy, /refund does not restore eligibility/u);
  assert.match(intro.offerCopy, /original 12-hour/u);
  const addon = describe({ plan: "plus", subscriptionKind: "classic_addon" });
  assert.equal(addon.name, "Plus Add-on");
  assert.match(addon.offerCopy, /Requires an active Classic license/u);
  assert.match(addon.offerCopy, /first-month offer does not apply/u);
  const classic = describe({ plan: "classic" });
  assert.match(classic.renewal, /No automatic renewal/u);
  assert.match(classic.offerCopy, /USD \$79 one-time; standard USD \$129/u);
});

test("checkout payload contains only the confirmed catalog choice and correct subscription kind", () => {
  assert.deepEqual(pricing.checkoutBody(pricing.makeSelection({ plan: "classic" }, beforeCutoff)), {
    plan: "classic", pricing: { catalog: fixtures.contract.catalog, offer: "classic_launch" }
  });
  assert.deepEqual(pricing.checkoutBody(pricing.makeSelection({ plan: "pro", interval: "annual", subscriptionKind: "classic_addon" }, beforeCutoff)), {
    plan: "studio", interval: "annual", subscriptionKind: "classic_addon",
    pricing: { catalog: fixtures.contract.catalog, offer: "standard" }
  });
  for (const { input } of monetaryCases) {
    const body = pricing.checkoutBody(pricing.makeSelection(input, beforeCutoff, input.offer === "plus_intro"));
    assert.deepEqual(Object.keys(body.pricing).sort(), ["catalog", "offer"]);
    assert.doesNotMatch(JSON.stringify(body), /unitAmount|firstChargeAmount|amountOff|priceId|coupon/u);
  }
});

test("server fixtures distinguish fresh confirmation, recovery, processing, and terminal states", () => {
  for (const [fixture, kind] of [["ready", "ready"], ["intro", "recoverable"], ["classic", "recoverable"],
    ["addon", "recoverable"], ["processing", "processing"], ["active", "terminal"]]) {
    assert.equal(pricing.parseCurrent(fixtures[fixture]).kind, kind, fixture);
  }
  const ready = pricing.parseCurrent(fixtures.ready);
  assert.equal(ready.selection, null);
  assert.equal(ready.pricing, null);
  assert.equal(ready.plan, "plus");
  assert.equal(ready.interval, "monthly");
  assert.equal(ready.subscriptionKind, null);
  assert.equal(pricing.parseCurrent({ ...fixtures.ready, status: "email_pending" }).kind, "processing");
  assert.equal(pricing.parseCurrent({ ...fixtures.ready, status: "processing" }).kind, "processing");
  for (const status of ["active", "refunded", "failed", "expired", "canceled"]) {
    assert.equal(pricing.parseCurrent({ ...fixtures.ready, status }).kind, "terminal");
    assert.equal(pricing.parseCurrent({ ...fixtures.intro, status }).kind, "terminal");
  }
});

test("bound expiration and campaign end are server facts, never inferred from the browser clock", () => {
  const past = "2020-01-01T00:00:00.000Z";
  const current = pricing.parseCurrent({
    ...fixtures.intro, updatedAt: past, expiresAt: past,
    pricing: { ...fixtures.intro.pricing, expiresAt: past }
  });
  assert.equal(current.kind, "recoverable");
  assert.equal(pricing.describe(current.selection, current.pricing).price, "USD $3");
  assert.equal(pricing.checkoutBody(current.selection).pricing.offer, "plus_intro");
});

test("malformed or inconsistent current-order data never becomes a resumable or fresh order", () => {
  const invalidBodies = [
    null, [], { ...fixtures.ready, ok: false }, { ...fixtures.ready, email: "someone@example.com" },
    { ...fixtures.ready, purchaseIntentId: "someone" }, { ...fixtures.ready, purchaseIntentId: "bpint_" },
    { ...fixtures.ready, purchaseIntentId: `bpint_${"x".repeat(115)}` },
    { ...fixtures.ready, status: "open" }, { ...fixtures.ready, plan: "pro" },
    { ...fixtures.ready, interval: null }, { ...fixtures.ready, interval: "yearly" },
    { ...fixtures.ready, updatedAt: "2026-02-30T12:00:00Z" },
    { ...fixtures.ready, expiresAt: "2026-09-20" }, { ...fixtures.ready, expiresAt: "2026-09-20T25:00:00Z" },
    { ...fixtures.ready, checkoutSessionId: "" }, { ...fixtures.ready, checkoutSessionId: "x".repeat(121) },
    { ...fixtures.ready, checkoutSessionId: "bcheckout_ready_unexpected" },
    { ...fixtures.ready, subscriptionKind: "standard" }, { ...fixtures.ready, pricing: fixtures.intro.pricing },
    { ...fixtures.intro, pricing: null }, { ...fixtures.intro, checkoutSessionId: null },
    { ...fixtures.intro, subscriptionKind: null }, { ...fixtures.intro, subscriptionKind: "classic_addon" },
    { ...fixtures.intro, interval: "annual" }, { ...fixtures.intro, plan: "studio" },
    { ...fixtures.classic, interval: "monthly" }, { ...fixtures.classic, subscriptionKind: "standard" },
    { ...fixtures.intro, status: "email_pending" }, { ...fixtures.intro, status: "ready_for_checkout" }
  ];
  for (const key of Object.keys(fixtures.ready)) {
    const body = { ...fixtures.ready };
    delete body[key];
    invalidBodies.push(body);
  }
  invalidBodies.forEach((body, index) => assert.throws(() => pricing.parseCurrent(body), statusError, `body ${index}`));
});

test("a frozen quote must use exact catalog amounts, arithmetic, currency, offer, and fields", () => {
  const badPricing = [
    {}, { ...fixtures.intro.pricing, catalog: "old" }, { ...fixtures.intro.pricing, currency: "eur" },
    { ...fixtures.intro.pricing, offer: "standard" }, { ...fixtures.intro.pricing, offer: "other" },
    { ...fixtures.intro.pricing, unitAmount: "900" }, { ...fixtures.intro.pricing, unitAmount: 900.1 },
    { ...fixtures.intro.pricing, amountOff: -600 }, { ...fixtures.intro.pricing, firstChargeAmount: 0 },
    { ...fixtures.intro.pricing, firstChargeAmount: 301 },
    { ...fixtures.intro.pricing, unitAmount: 1000, amountOff: 700, firstChargeAmount: 300 },
    { ...fixtures.intro.pricing, unitAmount: NaN }, { ...fixtures.intro.pricing, expiresAt: "invalid" },
    { ...fixtures.intro.pricing, priceId: "price_untrusted" }
  ];
  const selection = pricing.parseCurrent(fixtures.intro).selection;
  for (const frozen of badPricing) {
    assert.throws(() => pricing.parseCurrent({ ...fixtures.intro, pricing: frozen }), statusError);
    assert.throws(() => pricing.describe(selection, frozen), statusError);
  }
  const result = pricing.parseCurrent(fixtures.intro);
  assert.notEqual(result.pricing, fixtures.intro.pricing);
  assert.ok(Object.isFrozen(result));
});

test("Signature is a fixed $49 before and after the old campaign, with an isolated frozen quote", () => {
  for (const now of [Date.parse('2026-12-01'),Date.parse('2027-01-01')]) {
    const s = pricing.fromSearch("?plan=signature", now);
    assert.equal(s.plan,'classic');
    assert.equal(s.catalog,'2026-12-15.signature.v1');
    assert.equal(s.offer,'standard');
    assert.equal(pricing.describe(s).firstChargeAmount,4900);
    assert.equal(pricing.describe(s).name,'Signature');
    assert.equal(pricing.describe(s).amountOff,0);
    for(const param of ['offer=classic_launch','interval=monthly','catalog=2026-09-20.v1','subscriptionKind=classic_addon','plan=plus']) {
      assert.throws(()=>pricing.fromSearch('?plan=signature&'+param, now));
    }
    const frozen = {catalog:s.catalog,offer:'standard',unitAmount:4900,amountOff:0,
      firstChargeAmount:4900,currency:'usd',expiresAt:'2027-01-09T23:30:00Z'};
    assert.equal(pricing.describe(s,frozen).price,'USD $49');
    assert.throws(()=>pricing.describe(s,{...frozen,catalog:pricing.catalog,unitAmount:12900,firstChargeAmount:12900}));
    assert.throws(()=>pricing.describe(s,{...frozen,unitAmount:12900,firstChargeAmount:12900}));
    assert.throws(()=>pricing.makeSelection({plan:'plus',catalog:s.catalog}));
  }
});
