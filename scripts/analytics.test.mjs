/**
 * @file analytics.test — Browser analytics boundary integration tests
 * @module website/scripts
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = await readFile(resolve(ROOT, "assets/analytics.js"), "utf8");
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

function createReadyHarness() {
  const harness = createHarness({ analyticsEnabled: true, amplitudeApiKey: API_KEY });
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
