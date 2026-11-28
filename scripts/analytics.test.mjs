/**
 * @file analytics.test — Browser analytics boundary integration tests
 * @module website/scripts
 */

import { LOCALES, TRANSLATED_ROUTES, pagePath } from "./i18n/manifest.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = await readFile(resolve(ROOT, "assets/analytics.js"), "utf8");
const SITEMAP = await readFile(resolve(ROOT, "sitemap.xml"), "utf8");
const API_KEY = "0123456789abcdef0123456789abcdef";
const SITE_RELEASE = "a".repeat(40);
const ACCOUNT_A = "acct_11111111-1111-4111-8111-111111111111";
const ACCOUNT_B = "acct_22222222-2222-4222-8222-222222222222";

test("disabled local analytics neither loads the SDK nor accepts events", () => {
  const harness = createHarness({ analyticsEnabled: false, amplitudeApiKey: "" });

  assert.equal(harness.scripts.length, 0);
  assert.equal(harness.window.WireMagicAnalytics.track("website.page_viewed", {
    pageSurface: "home"
  }), false);
});

test("Production Google Ads measurement stays off for direct visits", () => {
  const harness = createHarness(
    {
      analyticsEnabled: false,
      amplitudeApiKey: "",
      googleAdsEnabled: true,
      googleAdsConversionId: "AW-18371310833",
      googleAdsDownloadLabel: "IeHMCNiTjt4cEPHpj7hE"
    }
  );

  assert.equal(harness.scripts.length, 0);
  assert.equal(harness.window.WireMagicAnalytics.reportInstallerDownloadConversion(), false);
});

test("Production Google Ads measurement loads for an attributed session and reports installer clicks", () => {
  const harness = createHarness(
    {
      analyticsEnabled: false,
      amplitudeApiKey: "",
      googleAdsEnabled: true,
      googleAdsConversionId: "AW-18371310833",
      googleAdsDownloadLabel: "IeHMCNiTjt4cEPHpj7hE"
    },
    { href: "https://wiremagic.ai/?gclid=raw-secret" }
  );

  assert.equal(harness.scripts.length, 1);
  assert.equal(
    harness.scripts[0].src,
    "https://www.googletagmanager.com/gtag/js?id=AW-18371310833"
  );
  assert.equal(harness.scripts[0].dataset.wiremagicGoogleAds, "true");
  assert.equal(harness.window.dataLayer.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(Array.from(harness.window.dataLayer[1]))), [
    "config",
    "AW-18371310833",
    { allow_enhanced_conversions: false }
  ]);

  assert.equal(harness.window.WireMagicAnalytics.reportInstallerDownloadConversion(), true);
  assert.equal(harness.window.dataLayer.length, 3);
  const conversion = Array.from(harness.window.dataLayer[2]);
  assert.equal(conversion[0], "event");
  assert.equal(conversion[1], "conversion");
  assert.equal(
    conversion[2].send_to,
    "AW-18371310833/IeHMCNiTjt4cEPHpj7hE"
  );
  assert.deepEqual(Object.keys(conversion[2]), ["send_to"]);
  assert.equal(
    harness.sessionStorage.getItem("wiremagic.googleAdsAttributedSession.v1"),
    "true"
  );
  assert.doesNotMatch(
    JSON.stringify(harness.sessionStorage.entries()),
    /raw-secret/u
  );
});

test("Google CPC UTM and the fixed session marker preserve attribution across pages", () => {
  const config = {
    analyticsEnabled: false,
    amplitudeApiKey: "",
    googleAdsEnabled: true,
    googleAdsConversionId: "AW-18371310833",
    googleAdsDownloadLabel: "IeHMCNiTjt4cEPHpj7hE"
  };
  const entry = createHarness(config, {
    href: "https://wiremagic.ai/balsamiq-desktop-replacement/?utm_source=Google&utm_medium=CPC"
  });
  assert.equal(entry.scripts.length, 1);

  const followup = createHarness(config, {
    href: "https://wiremagic.ai/download/",
    sessionEntries: [["wiremagic.googleAdsAttributedSession.v1", "true"]]
  });
  assert.equal(followup.scripts.length, 1);
  assert.equal(followup.window.WireMagicAnalytics.reportInstallerDownloadConversion(), true);

  const unrelated = createHarness(config, {
    href: "https://wiremagic.ai/?utm_source=newsletter&utm_medium=email"
  });
  assert.equal(unrelated.scripts.length, 0);
});

test("Google Ads measurement stays off outside Production and with incomplete config", () => {
  for (const config of [
    {
      environment: "staging",
      googleAdsEnabled: true,
      googleAdsConversionId: "AW-18371310833",
      googleAdsDownloadLabel: "IeHMCNiTjt4cEPHpj7hE"
    },
    {
      googleAdsEnabled: true,
      googleAdsConversionId: "AW-18371310833",
      googleAdsDownloadLabel: ""
    }
  ]) {
    const harness = createHarness({ analyticsEnabled: false, amplitudeApiKey: "", ...config });
    assert.equal(harness.scripts.length, 0);
    assert.equal(
      harness.window.WireMagicAnalytics.reportInstallerDownloadConversion(),
      false
    );
  }
});

test("EU SDK initializes once with SRI, no autocapture, and bounded attribution", () => {
  const harness = createHarness(
    { analyticsEnabled: true, amplitudeApiKey: API_KEY },
    {
      href:
        "https://wiremagic.ai/pricing/?utm_source=Google&utm_medium=Paid&utm_campaign=launch-1&gclid=raw-secret&email=ray@example.com",
      referrer: "https://news.example/path?private=secret"
    }
  );
  const sdk = createAmplitudeSdk();
  harness.window.amplitude = sdk.api;

  assert.equal(harness.scripts.length, 1);
  assert.equal(
    harness.scripts[0].src,
    "https://cdn.amplitude.com/libs/analytics-browser-2.45.4-min.js.gz"
  );
  assert.equal(harness.scripts[0].crossOrigin, "anonymous");
  assert.equal(
    harness.scripts[0].integrity,
    "sha384-ifHbN4qCg4r/AVId0apore3EJ4Acl5iEM4Tecp66augjPq0yH2vok9zSoFf6ZB2M"
  );

  harness.scripts[0].dispatch("load");
  harness.scripts[0].dispatch("load");

  assert.equal(sdk.initCalls.length, 1);
  assert.equal(sdk.initCalls[0].apiKey, API_KEY);
  assert.deepEqual(JSON.parse(JSON.stringify(sdk.initCalls[0].options)), {
    appVersion: SITE_RELEASE,
    serverZone: "EU",
    remoteConfig: { fetchRemoteConfig: false },
    autocapture: false
  });
  assert.equal(sdk.tracks.length, 1);
  assert.equal(sdk.tracks[0].eventName, "website.page_viewed");
  assert.deepEqual(JSON.parse(JSON.stringify(sdk.tracks[0].properties)), {
    wiremagic_product_key: "wiremagic",
    wiremagic_source: "website",
    wiremagic_environment: "production",
    wiremagic_event_version: 1,
    wiremagic_site_release: SITE_RELEASE,
    utmSource: "google",
    utmMedium: "paid",
    utmCampaign: "launch-1",
    referringDomain: "news.example",
    adClickSource: "google",
    pageSurface: "pricing"
  });
  assert.doesNotMatch(JSON.stringify(sdk.tracks[0]), /raw-secret|private=secret|ray@example/u);
});

test("registry rebuilds known events and rejects unknown or incomplete events", () => {
  const harness = createReadyHarness();
  const api = harness.window.WireMagicAnalytics;

  assert.equal(api.track("website.unknown", {}), false);
  assert.equal(api.track("website.checkout_redirected", {}), false);
  assert.equal(
    api.track("website.checkout_redirected", {
      plan: "plus",
      billingInterval: "annual",
      email: "not-allowed@example.com",
      arbitrary: "drop-me"
    }),
    true
  );

  const event = harness.sdk.tracks.at(-1);
  assert.equal(event.eventName, "website.checkout_redirected");
  assert.equal(event.properties.plan, "plus");
  assert.equal(event.properties.billingInterval, "annual");
  assert.equal("email" in event.properties, false);
  assert.equal("arbitrary" in event.properties, false);
});

test("every sitemap landing page retains its bounded surface through page and CTA delivery", () => {
  const urls = [...SITEMAP.matchAll(/<loc>([^<]+)<\/loc>/gu)].map((match) => match[1]);
  assert.ok(urls.length > 0, "the sitemap must contain public landing pages");
  const surfaces = new Set();

  for (const url of urls) {
    const harness = createReadyHarness({ href: `${url}?email=private@example.com#private-section` });
    const api = harness.window.WireMagicAnalytics;
    const surface = api.currentPageSurface();
    assert.notEqual(surface, "not_found", `${url} must not be reported as a missing page`);
    assert.match(surface, /^[a-z][a-z0-9_]*$/u);
    const localized = LOCALES.filter(l => l.code !== "en").find(l => new URL(url).pathname.startsWith(`/${l.code}/`));
    if (localized) {
      const route = new URL(url).pathname.slice(localized.code.length + 2).replace(/\/$/, "");
      assert.ok(TRANSLATED_ROUTES.includes(route));
      assert.equal(surface, api.surfaceForUrl(pagePath("en", route)), "translations retain the original surface");
    } else {
      assert.equal(surfaces.has(surface), false, `${url} must have its own reporting surface`);
      surfaces.add(surface);
    }

    const path = new URL(url).pathname;
    assert.equal(api.surfaceForUrl(url), surface);
    assert.equal(api.surfaceForUrl(`${path}?email=private@example.com#private-section`), surface);
    if (path !== "/") {
      assert.equal(api.surfaceForUrl(path.slice(0, -1)), surface);
    }

    const pageView = harness.sdk.tracks[0];
    assert.equal(pageView.eventName, "website.page_viewed");
    assert.equal(pageView.properties.pageSurface, surface);
    assert.equal(api.track("website.cta_clicked", {
      sourceSurface: surface,
      targetSurface: api.surfaceForUrl("/download/"),
      ctaAction: "download",
      purchaseEnabled: true
    }), true);
    assert.equal(harness.sdk.tracks.length, 2);
    const cta = harness.sdk.tracks[1];
    assert.equal(cta.eventName, "website.cta_clicked");
    assert.equal(cta.properties.sourceSurface, surface);
    assert.equal(cta.properties.targetSurface, "download");
    assert.doesNotMatch(JSON.stringify(harness.sdk.tracks), /private|example\.com|https:\/\//u);
  }
});

test("missing pages and unrecognized targets keep bounded labels without exposing paths", () => {
  const harness = createReadyHarness({
    href: "https://wiremagic.ai/private-document-missing/?email=private@example.com"
  });
  const api = harness.window.WireMagicAnalytics;
  assert.equal(api.currentPageSurface(), "not_found");
  assert.equal(harness.sdk.tracks[0].properties.pageSurface, "not_found");
  for (const target of [
    "/404.html",
    "/private-document-missing/",
    "https://external.example/ai-wireframe-tool/",
    "http://[invalid"
  ]) {
    assert.equal(api.surfaceForUrl(target), "not_found");
  }
  assert.equal(api.track("website.page_viewed", {
    pageSurface: "/private-document-missing/"
  }), false);
  assert.equal(harness.sdk.tracks.length, 1);
  assert.doesNotMatch(JSON.stringify(harness.sdk.tracks), /private|example\.com/u);
});

test("registry enforces conditional event semantics", () => {
  const harness = createReadyHarness();
  const api = harness.window.WireMagicAnalytics;

  assert.equal(api.track("website.purchase_form_accepted", { plan: "plus" }), false);
  assert.equal(
    api.track("website.purchase_form_accepted", {
      plan: "classic",
      billingInterval: "annual"
    }),
    false
  );
  assert.equal(
    api.track("website.purchase_form_accepted", {
      plan: "plus",
      billingInterval: "annual"
    }),
    true
  );
  assert.equal(
    api.track("website.purchase_flow_failed", {
      failureStage: "purchase_start",
      failureCategory: "network",
      plan: "plus"
    }),
    false
  );
  assert.equal(
    api.track("website.purchase_flow_failed", {
      failureStage: "purchase_start",
      failureCategory: "network",
      plan: "plus",
      billingInterval: "annual",
      rawError: "must be dropped"
    }),
    true
  );
  assert.equal(
    api.track("website.purchase_flow_failed", {
      failureStage: "form_validation",
      failureCategory: "validation",
      plan: "plus"
    }),
    true
  );
  assert.equal(
    api.track("website.purchase_quote_viewed", {
      plan: "plus", billingInterval: "monthly", offer: "plus_intro",
      purchaseEntrySurface: "desktop_handoff",
      email: "private@example.com", handoffToken: "wm_handoff_private"
    }), true
  );
  assert.equal(harness.sdk.tracks.at(-1).eventName, "website.purchase_quote_viewed");
  assert.equal(harness.sdk.tracks.at(-1).properties.purchaseEntrySurface, "desktop_handoff");
  assert.doesNotMatch(JSON.stringify(harness.sdk.tracks.at(-1)), /private@example|wm_handoff_private/u);
  assert.equal(api.track("website.purchase_quote_viewed", {
    plan: "plus", billingInterval: "annual", offer: "plus_intro",
    purchaseEntrySurface: "pricing"
  }), false);
  assert.equal(api.track("website.purchase_quote_viewed", {
    plan: "plus", billingInterval: "monthly", billingKind: "classic_addon", offer: "plus_intro",
    purchaseEntrySurface: "pricing"
  }), false);
  assert.equal(api.track("website.purchase_quote_viewed", {
    plan: "plus", billingInterval: "monthly", billingKind: "classic_addon", offer: "standard",
    purchaseEntrySurface: "pricing"
  }), true);
  assert.equal(api.track("website.purchase_submit_clicked", {
    plan: "classic", offer: "classic_launch"
  }), true);
  assert.equal(api.track("website.purchase_flow_failed", {
    failureStage: "checkout_abandon", failureCategory: "provider",
    plan: "plus", billingInterval: "monthly", offer: "plus_intro"
  }), true);
  assert.equal(
    api.track("website.account_action_completed", {
      accountAction: "billing_portal",
      outcome: "failed"
    }),
    false
  );
  assert.equal(
    api.track("website.account_action_completed", {
      accountAction: "billing_portal",
      outcome: "failed",
      failureCategory: "provider"
    }),
    true
  );
  assert.equal(
    api.track("website.account_action_completed", {
      accountAction: "device_release",
      outcome: "succeeded",
      failureCategory: "unknown"
    }),
    false
  );
  assert.equal(
    api.track("website.account_action_completed", {
      accountAction: "billing_portal",
      outcome: "local_only"
    }),
    false
  );
  assert.equal(
    api.track("website.account_action_completed", {
      accountAction: "logout",
      outcome: "local_only"
    }),
    true
  );
  assert.equal(
    api.track("website.desktop_open_clicked", { sourceSurface: "home" }),
    false
  );
  assert.equal(
    api.track("website.cta_clicked", {
      sourceSurface: "home",
      targetSurface: "download",
      ctaAction: "release_status",
      purchaseEnabled: true
    }),
    false
  );
  assert.equal(
    api.track("website.cta_clicked", {
      sourceSurface: "home",
      targetSurface: "download",
      ctaAction: "download",
      purchaseEnabled: false
    }),
    true
  );
});

test("pending operations stay bounded and an SDK load failure becomes a no-op", () => {
  const harness = createHarness({ analyticsEnabled: true, amplitudeApiKey: API_KEY });
  for (let index = 0; index < 80; index += 1) {
    harness.window.WireMagicAnalytics.track("website.page_viewed", {
      pageSurface: "home"
    });
  }
  const sdk = createAmplitudeSdk();
  harness.window.amplitude = sdk.api;
  harness.scripts[0].dispatch("load");
  assert.equal(sdk.tracks.length, 49);

  const failed = createHarness({ analyticsEnabled: true, amplitudeApiKey: API_KEY });
  failed.scripts[0].dispatch("error");
  assert.equal(
    failed.window.WireMagicAnalytics.track("website.page_viewed", {
      pageSurface: "home"
    }),
    false
  );
  assert.equal(failed.window.WireMagicAnalytics.identifyAccount(ACCOUNT_B), true);
  assert.equal(
    JSON.parse(
      failed.localStorage.getItem("wiremagic.analyticsAccountIdentity.v1")
    ).accountId,
    ACCOUNT_B
  );
  assert.equal(failed.window.WireMagicAnalytics.resetAccount(), true);
  assert.equal(failed.localStorage.getItem("wiremagic.analyticsAccountIdentity.v1"), null);
});

test("identity transitions evict ordinary events when the pending queue is full", () => {
  const harness = createHarness({ analyticsEnabled: true, amplitudeApiKey: API_KEY });
  for (let index = 0; index < 80; index += 1) {
    harness.window.WireMagicAnalytics.track("website.page_viewed", {
      pageSurface: "home"
    });
  }
  assert.equal(harness.window.WireMagicAnalytics.identifyAccount(ACCOUNT_B), true);
  assert.equal(harness.window.WireMagicAnalytics.resetAccount(), true);

  const sdk = createAmplitudeSdk(ACCOUNT_A);
  harness.window.amplitude = sdk.api;
  harness.scripts[0].dispatch("load");

  assert.deepEqual(sdk.operations.slice(-2), [`set:${ACCOUNT_B}`, "reset"]);
  assert.equal(sdk.tracks.length, 47);
});

test("identity transitions reset before account switches and after logout", () => {
  const marker = {
    accountId: ACCOUNT_A,
    identityExpiresAt: Date.now() + 60_000
  };
  const harness = createHarness(
    { analyticsEnabled: true, amplitudeApiKey: API_KEY },
    { localEntries: [["wiremagic.analyticsAccountIdentity.v1", JSON.stringify(marker)]] }
  );
  const sdk = createAmplitudeSdk(ACCOUNT_A);
  harness.window.amplitude = sdk.api;
  harness.scripts[0].dispatch("load");

  assert.equal(sdk.operations[0], `set:${ACCOUNT_A}`);
  assert.equal(harness.window.WireMagicAnalytics.identifyAccount(ACCOUNT_B), true);
  assert.deepEqual(sdk.operations.slice(-2), ["reset", `set:${ACCOUNT_B}`]);

  harness.window.WireMagicAnalytics.track("website.account_action_completed", {
    accountAction: "logout",
    outcome: "succeeded"
  });
  harness.window.WireMagicAnalytics.resetAccount();
  assert.deepEqual(sdk.operations.slice(-2), ["track:website.account_action_completed", "reset"]);
  assert.equal(
    harness.localStorage.getItem("wiremagic.analyticsAccountIdentity.v1"),
    null
  );
  assert.equal(harness.window.WireMagicAnalytics.identifyAccount("ray@example.com"), false);
});

test("expired identity resets before the first page event while transient storage failures do not crash", () => {
  const expired = {
    accountId: ACCOUNT_A,
    identityExpiresAt: Date.now() - 1
  };
  const harness = createHarness(
    { analyticsEnabled: true, amplitudeApiKey: API_KEY },
    { localEntries: [["wiremagic.analyticsAccountIdentity.v1", JSON.stringify(expired)]] }
  );
  const sdk = createAmplitudeSdk(ACCOUNT_A);
  harness.window.amplitude = sdk.api;
  harness.scripts[0].dispatch("load");
  assert.deepEqual(sdk.operations.slice(0, 2), ["reset", "track:website.page_viewed"]);

  assert.doesNotThrow(() => {
    createHarness(
      { analyticsEnabled: true, amplitudeApiKey: API_KEY },
      { storageThrows: true }
    );
  });
});

function createReadyHarness(options = {}) {
  const harness = createHarness({ analyticsEnabled: true, amplitudeApiKey: API_KEY }, options);
  const sdk = createAmplitudeSdk();
  harness.window.amplitude = sdk.api;
  harness.scripts[0].dispatch("load");
  return { ...harness, sdk };
}

function createHarness(config, options = {}) {
  const pageUrl = new URL(options.href ?? "https://wiremagic.ai/");
  const localStorage = createStorage(options.localEntries);
  const sessionStorage = createStorage(options.sessionEntries);
  const scripts = [];
  const window = {
    WIREMAGIC_SITE_CONFIG: {
      environment: "production",
      siteRelease: SITE_RELEASE,
      ...config
    },
    location: {
      href: pageUrl.href,
      hostname: pageUrl.hostname,
      origin: pageUrl.origin,
      pathname: pageUrl.pathname,
      search: pageUrl.search
    },
    addEventListener() {}
  };
  if (options.storageThrows) {
    Object.defineProperties(window, {
      localStorage: { get: () => { throw new Error("blocked"); } },
      sessionStorage: { get: () => { throw new Error("blocked"); } }
    });
  } else {
    window.localStorage = localStorage;
    window.sessionStorage = sessionStorage;
  }

  const document = {
    referrer: options.referrer ?? "",
    head: {
      append(script) {
        scripts.push(script);
      }
    },
    createElement(tagName) {
      assert.equal(tagName, "script");
      return createScriptElement();
    }
  };
  vm.runInNewContext(SOURCE, {
    console,
    Date,
    JSON,
    Object,
    Set,
    URL,
    URLSearchParams,
    encodeURIComponent,
    document,
    window
  });
  return { document, localStorage, scripts, sessionStorage, window };
}

function createScriptElement() {
  const listeners = new Map();
  return {
    async: false,
    crossOrigin: "",
    dataset: {},
    integrity: "",
    src: "",
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    dispatch(type) {
      listeners.get(type)?.();
    }
  };
}

function createAmplitudeSdk(initialUserId = "") {
  let userId = initialUserId;
  const initCalls = [];
  const operations = [];
  const tracks = [];
  return {
    initCalls,
    operations,
    tracks,
    api: {
      flush() {
        operations.push("flush");
      },
      getUserId() {
        return userId || undefined;
      },
      init(apiKey, options) {
        initCalls.push({ apiKey, options });
      },
      reset() {
        userId = "";
        operations.push("reset");
      },
      setUserId(value) {
        userId = value;
        operations.push(`set:${value}`);
      },
      track(eventName, properties) {
        tracks.push({ eventName, properties });
        operations.push(`track:${eventName}`);
      }
    }
  };
}

function createStorage(entries = []) {
  const values = new Map(entries);
  return {
    entries() {
      return [...values.entries()];
    },
    getItem(key) {
      return values.get(key) ?? null;
    },
    removeItem(key) {
      values.delete(key);
    },
    setItem(key, value) {
      values.set(key, value);
    }
  };
}
