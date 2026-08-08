/**
 * @file commercial-policy.test — public commercial-copy parity checks
 * @module website/scripts
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const pricingHtml = readFileSync(new URL("../pricing/index.html", import.meta.url), "utf8");
const privacyHtml = readFileSync(new URL("../privacy/index.html", import.meta.url), "utf8");
const purchaseHtml = readFileSync(new URL("../purchase/index.html", import.meta.url), "utf8");
const refundHtml = readFileSync(new URL("../refund/index.html", import.meta.url), "utf8");
const termsHtml = readFileSync(new URL("../terms/index.html", import.meta.url), "utf8");
const siteJs = readFileSync(new URL("../assets/site.js", import.meta.url), "utf8");
const sharedPolicy = readOptionalJson(
  new URL("../../docs/product/commercial-model/public-1.0-policy.fixture.json", import.meta.url),
);

test("Privacy lists every plan-specific Share Preview expiry from Pricing", () => {
  const expiryRow = pricingHtml.match(
    /<th scope="row">Default link expiry<\/th>([\s\S]*?)<\/tr>/u,
  );
  assert.ok(expiryRow, "Pricing must publish a Default link expiry row");

  const expiryDays = [...expiryRow[1].matchAll(/<td>(\d+) days<\/td>/gu)].map(
    (match) => Number(match[1]),
  );
  assert.deepEqual(expiryDays, [30, 90, 180, 365]);

  const expectedCopy = `${expiryDays.slice(0, -1).join(", ")}, or ${expiryDays.at(-1)} days`;
  assert.match(privacyHtml, /the publishing plan's default period/u);
  assert.ok(
    privacyHtml.includes(`currently ${expectedCopy}`),
    `Privacy must list the current plan expiries: ${expectedCopy}`,
  );
});

test("Plus Share Preview allowance stays aligned across Pricing and Purchase", () => {
  const shareRow = pricingHtml.match(
    /<th scope="row">Share Preview Links<\/th>([\s\S]*?)<\/tr>/u,
  );
  assert.ok(shareRow, "Pricing must publish a Share Preview Links row");

  const activeLinkLimits = [...shareRow[1].matchAll(/<td>(\d+) active/gu)].map(
    (match) => Number(match[1]),
  );
  assert.deepEqual(activeLinkLimits, [2, 5, 20, 50]);
  const plusActiveLinkLimit = activeLinkLimits[2];

  const staticPoints = purchaseHtml.match(
    /<ul class="selected-plan-list" data-selected-plan-points>([\s\S]*?)<\/ul>/u,
  );
  assert.ok(staticPoints, "Purchase must include a static selected-plan fallback");
  assert.ok(
    staticPoints[1].includes(`<li>${plusActiveLinkLimit} active Share Preview Links</li>`),
    "Purchase's static Plus fallback must match Pricing",
  );

  const plusPlanCopy = siteJs.match(
    /plus:\s*\{[\s\S]*?points:\s*\[([\s\S]*?)\]\s*\n\s*\},\s*\n\s*studio:/u,
  );
  assert.ok(plusPlanCopy, "site.js must publish Plus purchase-plan points");
  assert.ok(
    plusPlanCopy[1].includes(`"${plusActiveLinkLimit} active Share Preview Links"`),
    "Purchase's JavaScript Plus copy must match Pricing",
  );
});

test(
  "Pricing Share Preview limits match the superproject commercial fixture",
  { skip: sharedPolicy === null },
  () => {
    const shareRow = pricingHtml.match(
      /<th scope="row">Share Preview Links<\/th>([\s\S]*?)<\/tr>/u,
    );
    assert.ok(shareRow);
    const pricingLimits = [...shareRow[1].matchAll(/<td>(\d+) active/gu)].map(
      (match) => Number(match[1]),
    );
    const fixtureLimits = ["free", "classic", "plus", "pro"].map(
      (plan) => sharedPolicy.sharePreview[plan].activeLinkLimit,
    );
    assert.deepEqual(pricingLimits, fixtureLimits);
  },
);

test("Managed Payments disclosures stay aligned across commercial pages", () => {
  for (const [name, html] of [
    ["Pricing", pricingHtml],
    ["Purchase", purchaseHtml],
    ["Refund", refundHtml],
    ["Terms", termsHtml],
  ]) {
    assert.match(html, /Sold through\s+Link/u, `${name} must disclose Sold through Link`);
  }

  assert.match(purchaseHtml, /recurring subscription charges are processed by Sold through\s+Link/u);
  assert.match(termsHtml, /handles the recurring\s+charges and collection/u);
  assert.doesNotMatch(purchaseHtml, /statement will show\s+<strong>WIREMAGIC<\/strong>/u);
  assert.doesNotMatch(refundHtml, /made directly from\s+Yibi AI LLC/u);
  assert.doesNotMatch(refundHtml, /purchases from Yibi AI LLC/u);
  assert.doesNotMatch(termsHtml, /amount you paid us/u);
  assert.match(privacyHtml, /Deleting Link transaction data may\s+cancel all related subscriptions/u);
  assert.match(
    termsHtml,
    /a tax invoice may instead\s+identify Yibi AI LLC as the supplier/u
  );
  assert.match(
    termsHtml,
    /An ordinary voluntary cancellation normally takes effect at the\s+end of the current billing period/u
  );
  assert.match(
    refundHtml,
    /Link account or transaction-data deletion, fraud response,\s+or legal requirement may end the subscription/u
  );
});

test("Purchase submits one versioned, complete disclosure bundle", () => {
  assert.match(siteJs, /const PURCHASE_DISCLOSURE_VERSION = "2026-08-04\.v1"/u);
  assert.match(siteJs, /termsAccepted: true/u);
  assert.match(siteJs, /refundPolicyAccepted: true/u);
  assert.match(siteJs, /immediateDeliveryRequested: true/u);
  assert.match(siteJs, /disclosure: payload\.disclosure/u);
});

function readOptionalJson(url) {
  try {
    return JSON.parse(readFileSync(url, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}
