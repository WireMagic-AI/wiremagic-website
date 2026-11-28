import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import vm from "node:vm";

const root = resolve(import.meta.dirname, "..");
const sandbox = { URLSearchParams };
vm.runInNewContext(await readFile(resolve(root, "assets/purchase-pricing.js"), "utf8"), sandbox);
const pricing = sandbox.WireMagicPurchasePricing;
const pricingHtml = await readFile(resolve(root, "pricing/index.html"), "utf8");
const beforeCutoff = Date.parse("2026-09-20T00:00:00Z");
const LANGUAGES = ["en", "zh-CN", "zh-TW", "ja", "de", "fr", "es", "pt-BR"];
const offers = JSON.parse(pricingHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/u)[1]).offers;

test("visible initial pricing and structured offers match the confirmed acquisition catalog", () => {
  for (const [plan, name] of [["plus", "Plus (annual)"], ["studio", "Pro (annual)"]]) {
    const selection = pricing.makeSelection({ plan }, beforeCutoff);
    const quote = pricing.describe(selection);
    const advertised = offers.find((offer) => offer.name === name);
    assert.equal(Number(advertised.price) * 100, quote.firstChargeAmount, name);
    assert.equal(advertised.priceCurrency, "USD");
    const text = pricingHtml.match(new RegExp(`data-plan-price="${plan}">([^<]+)<`))[1];
    assert.equal(text, quote.cardPrice, `${plan} must not have a stale static fallback`);
    const billing = pricingHtml.match(new RegExp(`data-plan-billing="${plan}">([^<]+)<`))[1];
    assert.equal(billing, `${quote.price} billed yearly`, "annual charge remains next to the monthly equivalent");
    assert.match(pricingHtml, new RegExp(`data-plan-price-unit="${plan}">/month<`));
  }
  // The one-time plan is announced as Signature, coming soon. The page neither prices it nor offers
  // it to search engines; its launch price and end date live on in the catalogue (next test).
  assert.equal(offers.find((offer) => offer.name === "Classic"), undefined);
  assert.doesNotMatch(pricingHtml, /data-plan-(price|link|billing|offer)="classic"/u);
  assert.match(pricingHtml, /id="signature"[\s\S]*?Coming soon/u);
  assert.match(pricingHtml, /Annual saves 2 months vs\. regular monthly pricing/u);
});

test("the one-time plan has no entry and no price on any published page", async () => {
  const { PUBLIC_SITE_PATHS } = await import("./assert-public-site-tree.mjs");
  const pages = [];
  const collect = async (path) => {
    if ((await stat(resolve(root, path))).isDirectory()) {
      for (const name of await readdir(resolve(root, path))) await collect(`${path}/${name}`);
    } else if (path.endsWith(".html")) pages.push(path);
  };
  for (const path of PUBLIC_SITE_PATHS) await collect(path);
  assert.ok(pages.length > 100, "every published page is read");
  // A link that carries the plan is an entry, with or without the pricing page's hooks around it.
  // The same holds for the owner add-on, which no page offers any more.
  for (const page of pages) {
    assert.doesNotMatch(await readFile(resolve(root, page), "utf8"), /plan=classic|classic_addon/u, page);
  }
  // Neither its launch price nor its standard price is anywhere in a pricing file: not in the text,
  // not in the head, not in any structured block.
  for (const code of LANGUAGES) {
    const prefix = code === "en" ? "" : `${code}/`;
    const html = await readFile(resolve(root, `${prefix}pricing/index.html`), "utf8");
    assert.doesNotMatch(html, /\$79|\$129|"price":\s*"(?:79|129)"/u, `${prefix}pricing/`);
  }
  // Search engines are offered exactly the plans on sale, whatever a new offer is called.
  assert.deepEqual(offers.map((offer) => offer.name), ["Free", "Plus (annual)", "Pro (annual)"]);
});

test("the small print under the plans states currency, the guarantee, renewal, tax and the merchant of record", async () => {
  const text = (html) => html.replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ").trim();
  assert.equal(
    text(pricingHtml.match(/<div class="plans-fineprint">[\s\S]*?<\/div>/u)[0]),
    "All prices in USD. 7-day first-purchase guarantee Plus and Pro renew automatically. Cancel before renewal to stop future charges. " +
      "Checkout shows the final price and applicable tax before payment. Eligible payments are processed as Sold through Link ."
  );
  // The other languages are generated from this page, so each keeps the same three paragraphs.
  for (const code of LANGUAGES.filter((language) => language !== "en")) {
    const html = await readFile(resolve(root, `${code}/pricing/index.html`), "utf8");
    assert.equal((html.match(/<div class="plans-fineprint">[\s\S]*?<\/div>/u)[0].match(/<p\b/gu) ?? []).length, 3, code);
  }
});

test("first-party paid entry links express valid offers and owner kinds", () => {
  const links = [...pricingHtml.matchAll(/data-purchase-href="([^"]+)"/gu)]
    .map((match) => match[1].replaceAll("&amp;", "&"))
    .filter((href) => href.includes("purchase/"));
  const selections = links.map((href) => pricing.fromSearch(new URL(href, "https://wiremagic.ai/pricing/").search, beforeCutoff));
  // No purchase entry for the one-time plan on the pricing page, and a direct link is refused. The
  // catalogue still prices it, for the Terms and for records.
  assert.ok(!selections.some((choice) => choice.plan === "classic"));
  assert.throws(() => pricing.fromSearch("?plan=classic&offer=classic_launch", beforeCutoff));
  const direct = pricing.makeSelection({ plan: "classic", offer: "classic_launch" }, beforeCutoff);
  assert.equal(pricing.describe(direct).firstChargeAmount, 7900);
  assert.ok(selections.some((choice) => choice.plan === "plus" && choice.interval === "monthly" && choice.offer === "standard"));
  // The page has no section for Classic owners (Ray 2026-11-24: no one owns Classic), so it offers
  // no owner add-on either. The catalogue still prices one at the standard offer.
  assert.ok(!selections.some((choice) => choice.subscriptionKind === "classic_addon"));
  assert.doesNotMatch(pricingHtml.match(/<main\b[\s\S]*?<\/main>/u)[0].replace(/<details class="faq-item" id="intro-offer-terms">[\s\S]*?<\/details>/u, ""), /Classic/u);
  const addon = pricing.makeSelection({ plan: "plus", interval: "annual", subscriptionKind: "classic_addon", offer: "standard" }, beforeCutoff);
  assert.equal(addon.subscriptionKind, "classic_addon");
  assert.equal(addon.offer, "standard");
});

test("no purchase line, in any language, sells a feature that is free", async () => {
  // Editing, any number of pages, BMPR conversion and alternative designs are free on every plan.
  const dictionaries = {};
  for (const code of LANGUAGES) {
    dictionaries[code] = JSON.parse(await readFile(resolve(root, `scripts/i18n/commerce-locales/${code}.json`), "utf8"));
  }
  const inputs = [{ plan: "classic" }];
  for (const plan of ["plus", "studio"]) {
    for (const interval of ["monthly", "annual"]) {
      for (const subscriptionKind of ["standard", "classic_addon"]) inputs.push({ plan, interval, subscriptionKind, offer: "standard" });
    }
  }
  for (const input of inputs) {
    const quote = pricing.describe(pricing.makeSelection(input, Date.parse("2026-12-01T00:00:00Z")));
    for (const line of [quote.tagline, ...quote.points]) {
      assert.doesNotMatch(line, /BMPR|alternative (?:versions|designs)|\bpages?\b|editing|editor/iu, line);
      for (const code of LANGUAGES) assert.doesNotMatch(dictionaries[code][line], /BMPR/u, `${code}: ${line}`);
    }
  }
});

test("purchase stays closed until cookie bootstrap and keeps both explicit consent fields", async () => {
  const html = await readFile(resolve(root, "purchase/index.html"), "utf8");
  assert.match(html, /data-purchase-editor hidden/u);
  assert.match(html, /type="checkbox" name="terms" required disabled/u);
  assert.match(html, /name="digitalDelivery"\s+required\s+disabled/u);
  // What the buyer agrees to: both sentences as published, the first one naming both documents.
  const consents = [...html.matchAll(/<label class="terms-check">[\s\S]*?<\/label>/gu)].map((match) => match[0]);
  assert.deepEqual(
    consents.map((label) => label.replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ").trim()),
    [
      "I agree to the Terms and Refund &amp; Cancellation Policy , and understand the final currency, tax, and total are shown at Checkout.",
      "I expressly request immediate digital delivery after payment and understand that starting delivery may reduce or end a statutory withdrawal right where permitted by law."
    ]
  );
  assert.match(consents[0], /href="\.\.\/terms\/"[\s\S]*href="\.\.\/refund\/"/u);
  // The same two sentences in all eight languages are recorded under one disclosure version. A change
  // to any of them must come with a new version, or with this digest changed on purpose.
  const consentKeys = [
    "I agree to the", "Terms", "and", "Refund & Cancellation Policy",
    ", and understand the final currency, tax, and total are shown at Checkout.",
    "I expressly request immediate digital delivery after payment and understand that starting delivery may reduce or end a statutory withdrawal right where permitted by law."
  ];
  const wording = [];
  for (const code of LANGUAGES) {
    const dictionary = JSON.parse(await readFile(resolve(root, `scripts/i18n/commerce-locales/${code}.json`), "utf8"));
    wording.push(consentKeys.map((key) => dictionary[key]));
  }
  assert.equal(
    createHash("sha256").update(JSON.stringify([pricing.disclosure, wording])).digest("hex"),
    "1f30ee219f8e6e35288d8934b2a684744ca09e99aa5795f2ba12564edd288653",
    "consent wording changed in some language"
  );
  assert.match(html, /data-purchase-submit\s+disabled/u);
  assert.ok(html.indexOf("assets/purchase-pricing.js") < html.indexOf("assets/purchase-flow.js"));
  assert.ok(html.indexOf("assets/purchase-flow.js") < html.indexOf("assets/site.js"));
  assert.match(html, /First month USD \$3, then USD \$9\/month/u);
  assert.match(html, /data-selected-plan-price>USD \$90/u);
});

test("cancel return makes no payment-failure claim and starts with authoritative status", async () => {
  const html = await readFile(resolve(root, "billing/cancel/index.html"), "utf8");
  assert.doesNotMatch(html, /No charge completed|No WireMagic purchase was completed/u);
  assert.match(html, /Returning here does not confirm whether a payment completed/u);
  assert.match(html, /data-purchase-retry-link hidden/u);
  assert.ok(html.includes("assets/purchase-flow.js"));
});

test("Classic lifetime scope includes existing owners and future desktop versions without changing prices", async () => {
  for (const [offer, amount] of [["classic_launch", 7900], ["standard", 12900]]) {
    const quote = pricing.describe(pricing.makeSelection({ plan: "classic", offer }, beforeCutoff));
    assert.equal(quote.firstChargeAmount, amount);
    assert.equal(quote.billing, "Buy once. Use forever.");
    assert.equal(quote.cardBilling, quote.billing);
    assert.ok(quote.points.includes("All future version updates included"));
    assert.ok(quote.points.includes("Use on up to 2 devices"));
    assert.ok(quote.points.includes("No monthly AI credits; optional Plus or Pro Add-on"));
    assert.match(quote.renewal, /No automatic renewal/);
  }
  // The pricing page says nothing about Classic any more; what a Classic license grants is stated
  // by the catalogue above and by the Terms below.
  const terms = (await readFile(resolve(root, "terms/index.html"), "utf8")).replace(/\s+/g, " ");
  assert.match(terms, /future versions generally released for WireMagic Classic, with no additional upgrade fee/);
  assert.match(terms, /Classic licenses purchased before this update/);
  assert.match(terms, /Renaming the same Classic desktop product does not remove these update rights/);
  assert.match(terms, /at least once every 60 days/);
  assert.match(terms, /reauthorization is free/);
  assert.match(terms, /separately sold products or AI and cloud subscriptions/);
  assert.doesNotMatch(terms, /1\.x|not a promise of every future major version/);
});
