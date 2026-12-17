/**
 * @file analytics — Bounded Amplitude Browser Analytics for the public website
 * @module website/assets
 *
 * Owns: website event schema, attribution, identity transitions, and SDK loading.
 * Does not own: billing/account authority, UI behavior, or delivery guarantees.
 */

(function initializeWireMagicAnalytics() {
  "use strict";

  if (window.WireMagicPrivateAccountFlow || window.WireMagicAnalytics) return;
  // The handoff bootstrap may be blocked or storage unavailable after the redirect.
  if (window.location?.pathname === "/account/") {
    try {
      if (window.location.hash?.startsWith("#desktop-google-v1=") ||
          window.sessionStorage.getItem("wiremagic.desktop-request.v1")) return;
    } catch { return; }
  }

  const SDK_URL = "https://cdn.amplitude.com/libs/analytics-browser-2.45.4-min.js.gz";
  const SDK_INTEGRITY =
    "sha384-ifHbN4qCg4r/AVId0apore3EJ4Acl5iEM4Tecp66augjPq0yH2vok9zSoFf6ZB2M";
  const ACCOUNT_IDENTITY_STORAGE_KEY = "wiremagic.analyticsAccountIdentity.v1";
  const GOOGLE_ADS_ID_PATTERN = /^AW-[0-9]{6,20}$/u;
  const GOOGLE_ADS_LABEL_PATTERN = /^[A-Za-z0-9_-]{6,100}$/u;
  const GOOGLE_ADS_SESSION_STORAGE_KEY = "wiremagic.googleAdsAttributedSession.v1";
  const ATTRIBUTION_STORAGE_KEY = "wiremagic.analyticsAttribution.v1";
  const MAX_PENDING_OPERATIONS = 50;
  const ACCOUNT_FRESHNESS_MS = 24 * 60 * 60 * 1000;
  const MAX_ACCOUNT_IDENTITY_MS = 32 * 24 * 60 * 60 * 1000;
  const API_KEY_PATTERN = /^[a-f0-9]{32}$/iu;
  const ACCOUNT_ID_PATTERN = /^acct_[A-Za-z0-9_-]{1,115}$/u;
  const SITE_RELEASE_PATTERN = /^(?:local|[a-f0-9]{40,64})$/iu;
  const SAFE_ATTRIBUTION_PATTERN = /^[A-Za-z0-9._~+-]{1,100}$/u;
  const HOSTNAME_PATTERN = /^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u;

  const PAGE_SURFACES = Object.freeze({
    // Only published localized routes share these existing bounded surfaces.
    ...Object.fromEntries(["zh-CN", "zh-TW", "ja", "de", "fr", "es", "pt-BR"].flatMap(locale =>
      Object.entries({ "": "home", about: "about", pricing: "pricing", download: "download",
        "ai-wireframe-tool": "ai_wireframe_tool", "bmpr-import": "bmpr_import",
        help: "help", "help/install-and-update": "help_install_and_update",
        "help/purchase-and-account": "help_purchase_and_account", "help/ai-basics": "help_ai_basics",
        "help/open-bmpr-files": "help_open_bmpr_files", "help/plans-and-view-only": "help_plans_and_view_only",
        "help/ai-and-your-data": "help_ai_and_your_data", "help/share-preview-links": "help_share_preview_links",
        "help/agent-bridge": "help_agent_bridge" })
        .map(([route, surface]) => [`/${locale}/${route ? `${route}/` : ""}`, surface]))),
    // gallery-surfaces:start (written by scripts/site/gallery.mjs)
    "/gallery/": "gallery",
    "/gallery/kubernetes/": "gallery_kubernetes",
    "/gallery/redis/": "gallery_redis",
    "/gallery/sqlite/": "gallery_sqlite",
    // gallery-surfaces:end
    "/": "home",
    "/about/": "about",
    "/account/": "account",
    "/ai-wireframe-tool/": "ai_wireframe_tool",
    "/balsamiq-desktop-end-of-sale/": "balsamiq_end_of_sale",
    "/balsamiq-desktop-replacement/": "balsamiq_replacement",
    "/billing/cancel/": "billing_cancel",
    "/billing/success/": "billing_success",
    "/bmpr-import/": "bmpr_import",
    "/changelog/": "changelog",
    "/contact/": "contact",
    "/download/": "download",
    "/help/": "help",
    "/help/install-and-update/": "help_install_and_update",
    "/help/purchase-and-account/": "help_purchase_and_account",
    "/help/agent-bridge/": "help_agent_bridge",
    "/help/ai-and-your-data/": "help_ai_and_your_data",
    "/help/ai-basics/": "help_ai_basics",
    "/help/open-bmpr-files/": "help_open_bmpr_files",
    "/help/plans-and-view-only/": "help_plans_and_view_only",
    "/help/share-preview-links/": "help_share_preview_links",
    "/pricing/": "pricing",
    "/privacy/": "privacy",
    "/purchase/": "purchase",
    "/refund/": "refund",
    "/terms/": "terms"
  });
  const PAGE_SURFACE_VALUES = new Set([...Object.values(PAGE_SURFACES), "not_found"]);
  const PROPERTY_SANITIZERS = Object.freeze({
    accountAction: enumSanitizer([
      "login_code_request",
      "login_verify",
      "logout",
      "billing_portal",
      "upgrade_to_pro",
      "device_release"
    ]),
    billingInterval: enumSanitizer(["monthly", "annual"]),
    billingKind: enumSanitizer(["standard", "classic_addon"]),
    ctaAction: enumSanitizer(["release_status", "purchase", "download"]),
    downloadArchitecture: enumSanitizer(["arm64", "x64", "universal", "unknown"]),
    downloadChannel: enumSanitizer(["stable"]),
    downloadPlatform: enumSanitizer(["macos", "windows"]),
    failureCategory: enumSanitizer([
      "validation",
      "rate_limited",
      "auth",
      "network",
      "configuration",
      "provider",
      "unknown"
    ]),
    failureStage: enumSanitizer(["form_validation", "purchase_start", "checkout_session", "checkout_abandon"]),
    identityMethod: enumSanitizer(["account_session", "email_entry"]),
    offer: enumSanitizer(["standard", "plus_intro", "classic_launch"]),
    purchaseEntrySurface: enumSanitizer(["pricing", "desktop_handoff", "billing_cancel", "direct_unknown"]),
    outcome: enumSanitizer(["succeeded", "failed", "local_only"]),
    pageSurface: enumSanitizer(PAGE_SURFACE_VALUES),
    plan: enumSanitizer(["classic", "plus", "studio"]),
    purchaseEnabled: booleanSanitizer,
    purchaseStatus: enumSanitizer(["active", "failed", "expired", "canceled", "refunded"]),
    sourceSurface: enumSanitizer(PAGE_SURFACE_VALUES),
    targetSurface: enumSanitizer(PAGE_SURFACE_VALUES)
  });
  const EVENT_REGISTRY = Object.freeze({
    "website.page_viewed": eventDefinition(["pageSurface"]),
    "website.cta_clicked": eventDefinition(
      ["sourceSurface", "targetSurface", "ctaAction", "purchaseEnabled"],
      ["plan", "billingInterval", "billingKind", "offer"]
    ),
    "website.pricing_interval_changed": eventDefinition(["billingInterval"]),
    "website.purchase_quote_viewed": eventDefinition(
      ["plan", "offer", "purchaseEntrySurface"], ["billingInterval", "billingKind", "identityMethod"]
    ),
    "website.purchase_submit_clicked": eventDefinition(["plan", "offer"], ["billingInterval", "billingKind", "identityMethod"]),
    "website.purchase_form_accepted": eventDefinition(["plan"], ["billingInterval", "billingKind", "offer", "identityMethod"]),
    "website.checkout_redirected": eventDefinition(["plan"], ["billingInterval", "billingKind", "offer", "identityMethod"]),
    "website.purchase_flow_failed": eventDefinition(
      ["failureStage", "failureCategory"],
      ["plan", "billingInterval", "billingKind", "offer", "identityMethod"]
    ),
    "website.purchase_plan_change_completed": eventDefinition(["plan", "offer"], ["billingInterval", "billingKind", "identityMethod"]),
    "website.purchase_status_resolved": eventDefinition(
      ["purchaseStatus"],
      ["plan", "billingInterval", "billingKind", "offer"]
    ),
    "website.account_action_completed": eventDefinition(
      ["accountAction", "outcome"],
      ["failureCategory", "plan"]
    ),
    "website.download_clicked": eventDefinition([
      "downloadPlatform",
      "downloadArchitecture",
      "downloadChannel",
      "sourceSurface"
    ]),
    "website.desktop_open_clicked": eventDefinition(["sourceSurface"])
  });

  const siteConfig = window.WIREMAGIC_SITE_CONFIG ?? {};
  const environment = siteConfig.environment === "staging" ? "staging" : "production";
  const apiKey = typeof siteConfig.amplitudeApiKey === "string" ? siteConfig.amplitudeApiKey : "";
  const siteRelease = SITE_RELEASE_PATTERN.test(siteConfig.siteRelease ?? "")
    ? siteConfig.siteRelease
    : "local";
  const enabled = siteConfig.analyticsEnabled === true && API_KEY_PATTERN.test(apiKey);
  const googleAdsConversionId = siteConfig.googleAdsConversionId ?? "";
  const googleAdsDownloadLabel = siteConfig.googleAdsDownloadLabel ?? "";
  const googleAdsEnabled =
    siteConfig.googleAdsEnabled === true &&
    environment === "production" &&
    GOOGLE_ADS_ID_PATTERN.test(googleAdsConversionId) &&
    GOOGLE_ADS_LABEL_PATTERN.test(googleAdsDownloadLabel);
  const googleAdsSessionEligible = googleAdsEnabled && isGoogleAdsAttributedSession();
  const pendingOperations = [];
  const attribution = enabled ? captureSessionAttribution() : {};
  let sdkReady = false;
  let sdkFailed = false;

  const analytics = Object.freeze({
    currentPageSurface,
    flush,
    identifyAccount,
    reportInstallerDownloadConversion,
    resetAccount,
    surfaceForUrl,
    track
  });
  window.WireMagicAnalytics = analytics;

  if (googleAdsSessionEligible) loadGoogleAdsTag();
  if (!enabled) return;

  enqueue({ kind: "reconcile", marker: readAccountIdentityMarker() });
  track("website.page_viewed", { pageSurface: currentPageSurface() });
  loadAmplitudeSdk();
  window.addEventListener("pagehide", flush);

  function track(eventName, properties = {}) {
    if (!enabled || sdkFailed) return false;
    const event = sanitizeEvent(eventName, properties);
    if (!event) return false;
    enqueue({ kind: "track", event });
    return true;
  }

  function identifyAccount(accountId, expiresAt) {
    if (!enabled || !isAccountId(accountId)) return false;
    const marker = createAccountIdentityMarker(accountId, expiresAt);
    writeBrowserStorage("localStorage", ACCOUNT_IDENTITY_STORAGE_KEY, marker);
    if (!sdkFailed) enqueue({ kind: "identify", marker });
    return true;
  }

  function resetAccount() {
    removeBrowserStorage("localStorage", ACCOUNT_IDENTITY_STORAGE_KEY);
    if (!enabled) return false;
    if (!sdkFailed) enqueue({ kind: "reset" });
    return true;
  }

  function flush() {
    if (!sdkReady || typeof window.amplitude?.flush !== "function") return;
    try {
      window.amplitude.flush();
    } catch {
      // Analytics must never interfere with navigation or account/billing flows.
    }
  }

  function reportInstallerDownloadConversion() {
    if (!googleAdsSessionEligible) return false;
    try {
      window.gtag("event", "conversion", {
        send_to: `${googleAdsConversionId}/${googleAdsDownloadLabel}`
      });
    } catch {
      return false;
    }
    return true;
  }

  function isGoogleAdsAttributedSession() {
    if (readBrowserStorage("sessionStorage", GOOGLE_ADS_SESSION_STORAGE_KEY) === true) {
      return true;
    }

    const params = new URLSearchParams(window.location.search);
    const hasGoogleClickId = ["gclid", "dclid", "gbraid", "wbraid"].some((key) =>
      params.has(key)
    );
    const hasGoogleCpcUtm =
      params.get("utm_source")?.toLowerCase() === "google" &&
      params.get("utm_medium")?.toLowerCase() === "cpc";
    if (!hasGoogleClickId && !hasGoogleCpcUtm) return false;

    // Persist only eligibility, never the advertising click identifier itself.
    writeBrowserStorage("sessionStorage", GOOGLE_ADS_SESSION_STORAGE_KEY, true);
    return true;
  }

  function loadGoogleAdsTag() {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function gtag() {
      window.dataLayer.push(arguments);
    };
    window.gtag("js", new Date());
    window.gtag("config", googleAdsConversionId, {
      allow_enhanced_conversions: false
    });

    const script = document.createElement("script");
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(googleAdsConversionId)}`;
    script.async = true;
    script.dataset.wiremagicGoogleAds = "true";
    document.head.append(script);
  }

  function enqueue(operation) {
    if (sdkReady) {
      execute(operation);
      return;
    }
    if (pendingOperations.length < MAX_PENDING_OPERATIONS) {
      pendingOperations.push(operation);
      return;
    }
    if (operation.kind === "track") return;

    const trackIndex = pendingOperations.findIndex((pending) => pending.kind === "track");
    if (trackIndex >= 0) {
      pendingOperations.splice(trackIndex, 1);
    } else {
      // With no events between them, only the latest identity state is observable.
      pendingOperations.length = 0;
    }
    pendingOperations.push(operation);
  }

  function execute(operation) {
    try {
      if (operation.kind === "track") {
        window.amplitude.track(operation.event.eventName, operation.event.properties);
        return;
      }
      if (operation.kind === "reset") {
        window.amplitude.reset();
        return;
      }
      applyIdentityMarker(operation.marker);
    } catch {
      // Vendor failures are intentionally lossy and cannot block the product path.
    }
  }

  function applyIdentityMarker(marker) {
    const currentUserId = safeCurrentUserId();
    if (!marker) {
      if (currentUserId) window.amplitude.reset();
      return;
    }
    if (currentUserId && currentUserId !== marker.accountId) {
      window.amplitude.reset();
    }
    window.amplitude.setUserId(marker.accountId);
  }

  function safeCurrentUserId() {
    try {
      const value = window.amplitude.getUserId?.();
      return isAccountId(value) ? value : "";
    } catch {
      return "";
    }
  }

  function loadAmplitudeSdk() {
    if (typeof window.amplitude?.init === "function") {
      initializeSdk();
      return;
    }
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.integrity = SDK_INTEGRITY;
    script.dataset.wiremagicAmplitudeSdk = "true";
    script.addEventListener("load", initializeSdk, { once: true });
    script.addEventListener("error", failSdk, { once: true });
    document.head.append(script);
  }

  function initializeSdk() {
    if (sdkReady || sdkFailed || typeof window.amplitude?.init !== "function") return;
    try {
      window.amplitude.init(apiKey, {
        appVersion: siteRelease,
        serverZone: "EU",
        remoteConfig: { fetchRemoteConfig: false },
        autocapture: false
      });
      sdkReady = true;
      const operations = pendingOperations.splice(0, pendingOperations.length);
      operations.forEach(execute);
    } catch {
      failSdk();
    }
  }

  function failSdk() {
    sdkFailed = true;
    pendingOperations.length = 0;
  }

  function sanitizeEvent(eventName, input) {
    const definition = EVENT_REGISTRY[eventName];
    if (!definition || !isPlainObject(input)) return null;
    const properties = {
      wiremagic_product_key: "wiremagic",
      wiremagic_source: "website",
      wiremagic_environment: environment,
      wiremagic_event_version: 1,
      wiremagic_site_release: siteRelease,
      ...attribution
    };
    for (const key of definition.allowed) {
      const sanitized = PROPERTY_SANITIZERS[key]?.(input[key]);
      if (sanitized !== undefined) properties[key] = sanitized;
    }
    if (definition.required.some((key) => properties[key] === undefined)) return null;
    if (!hasValidEventSemantics(eventName, properties)) return null;
    return { eventName, properties };
  }

  function hasValidEventSemantics(eventName, properties) {
    if (properties.offer === "plus_intro" &&
        (properties.plan !== "plus" || properties.billingInterval !== "monthly" ||
         properties.billingKind === "classic_addon")) {
      return false;
    }
    if (properties.billingKind !== undefined &&
        (properties.plan === "classic" ||
         (properties.billingKind === "classic_addon" && properties.offer !== undefined &&
          properties.offer !== "standard"))) return false;
    if (properties.offer === "classic_launch" &&
        (properties.plan !== "classic" || properties.billingInterval !== undefined)) {
      return false;
    }
    if (
      eventName === "website.purchase_quote_viewed" ||
      eventName === "website.purchase_submit_clicked" ||
      eventName === "website.purchase_form_accepted" ||
      eventName === "website.checkout_redirected" ||
      eventName === "website.purchase_plan_change_completed"
    ) {
      const subscription = properties.plan === "plus" || properties.plan === "studio";
      return subscription
        ? properties.billingInterval !== undefined
        : properties.billingInterval === undefined;
    }
    if (
      eventName === "website.purchase_flow_failed" &&
      properties.failureStage !== "form_validation" &&
      properties.plan !== undefined
    ) {
      const subscription = properties.plan === "plus" || properties.plan === "studio";
      return subscription
        ? properties.billingInterval !== undefined
        : properties.billingInterval === undefined;
    }
    if (eventName === "website.account_action_completed") {
      if ((properties.outcome === "failed") !== (properties.failureCategory !== undefined)) {
        return false;
      }
      return properties.outcome !== "local_only" || properties.accountAction === "logout";
    }
    if (eventName === "website.desktop_open_clicked") {
      return properties.sourceSurface === "billing_success";
    }
    if (eventName === "website.cta_clicked") {
      if (properties.ctaAction === "purchase") {
        return properties.purchaseEnabled === true && properties.targetSurface === "purchase";
      }
      if (properties.ctaAction === "download") {
        return properties.targetSurface === "download";
      }
      return (
        properties.ctaAction === "release_status" &&
        properties.purchaseEnabled === false &&
        properties.targetSurface === "download"
      );
    }
    return true;
  }

  function captureSessionAttribution() {
    const stored = readBrowserStorage("sessionStorage", ATTRIBUTION_STORAGE_KEY);
    const sanitizedStored = sanitizeAttribution(stored);
    if (Object.keys(sanitizedStored).length > 0) return sanitizedStored;

    const params = new URLSearchParams(window.location.search);
    const captured = sanitizeAttribution({
      utmSource: params.get("utm_source"),
      utmMedium: params.get("utm_medium"),
      utmCampaign: params.get("utm_campaign"),
      utmTerm: params.get("utm_term"),
      utmContent: params.get("utm_content"),
      referringDomain: externalReferringDomain(),
      adClickSource: adClickSource(params)
    });
    if (Object.keys(captured).length > 0) {
      writeBrowserStorage("sessionStorage", ATTRIBUTION_STORAGE_KEY, captured);
    }
    return captured;
  }

  function sanitizeAttribution(input) {
    if (!isPlainObject(input)) return {};
    const output = {};
    for (const key of ["utmSource", "utmMedium", "utmCampaign", "utmTerm", "utmContent"]) {
      const value = input[key];
      if (typeof value !== "string" || !SAFE_ATTRIBUTION_PATTERN.test(value)) continue;
      output[key] = key === "utmSource" || key === "utmMedium" ? value.toLowerCase() : value;
    }
    if (
      typeof input.referringDomain === "string" &&
      HOSTNAME_PATTERN.test(input.referringDomain)
    ) {
      output.referringDomain = input.referringDomain.toLowerCase();
    }
    const safeAdSource = enumSanitizer([
      "google",
      "meta",
      "microsoft",
      "tiktok",
      "x",
      "linkedin",
      "reddit",
      "other"
    ])(input.adClickSource);
    if (safeAdSource) output.adClickSource = safeAdSource;
    return output;
  }

  function externalReferringDomain() {
    if (!document.referrer) return undefined;
    try {
      const hostname = new URL(document.referrer).hostname;
      return hostname && hostname !== window.location.hostname ? hostname : undefined;
    } catch {
      return undefined;
    }
  }

  function adClickSource(params) {
    const sources = [
      [["gclid", "dclid", "gbraid", "wbraid"], "google"],
      [["fbclid"], "meta"],
      [["msclkid"], "microsoft"],
      [["ttclid"], "tiktok"],
      [["twclid"], "x"],
      [["li_fat_id"], "linkedin"],
      [["rdt_cid"], "reddit"],
      [["ko_click_id"], "other"]
    ];
    return sources.find(([keys]) => keys.some((key) => params.has(key)))?.[1];
  }

  function readAccountIdentityMarker() {
    const marker = readBrowserStorage("localStorage", ACCOUNT_IDENTITY_STORAGE_KEY);
    if (
      !isPlainObject(marker) ||
      !isAccountId(marker.accountId) ||
      !Number.isSafeInteger(marker.identityExpiresAt) ||
      marker.identityExpiresAt <= Date.now() ||
      marker.identityExpiresAt > Date.now() + MAX_ACCOUNT_IDENTITY_MS
    ) {
      removeBrowserStorage("localStorage", ACCOUNT_IDENTITY_STORAGE_KEY);
      return null;
    }
    return marker;
  }

  function createAccountIdentityMarker(accountId, expiresAt) {
    const now = Date.now();
    const parsedExpiresAt = Date.parse(expiresAt ?? "");
    const identityExpiresAt =
      Number.isFinite(parsedExpiresAt) && parsedExpiresAt > now
        ? Math.min(parsedExpiresAt, now + MAX_ACCOUNT_IDENTITY_MS)
        : now + ACCOUNT_FRESHNESS_MS;
    return { accountId, identityExpiresAt };
  }

  function currentPageSurface() {
    return pageSurfaceForPath(window.location.pathname);
  }

  function surfaceForUrl(value) {
    try {
      const url = new URL(value, window.location.href);
      if (url.origin !== window.location.origin) return "not_found";
      return pageSurfaceForPath(url.pathname);
    } catch {
      return "not_found";
    }
  }

  function pageSurfaceForPath(pathname) {
    const normalized = normalizePathname(pathname);
    return PAGE_SURFACES[normalized] ?? "not_found";
  }

  function normalizePathname(pathname) {
    if (pathname === "/") return "/";
    return `/${String(pathname).split("/").filter(Boolean).join("/")}/`;
  }

  function eventDefinition(required, optional = []) {
    return Object.freeze({ required, allowed: [...required, ...optional] });
  }

  function enumSanitizer(values) {
    const allowed = values instanceof Set ? values : new Set(values);
    return (value) => (typeof value === "string" && allowed.has(value) ? value : undefined);
  }

  function booleanSanitizer(value) {
    return typeof value === "boolean" ? value : undefined;
  }

  function isAccountId(value) {
    return typeof value === "string" && ACCOUNT_ID_PATTERN.test(value);
  }

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function readBrowserStorage(storageName, key) {
    try {
      const storage = window[storageName];
      const value = storage.getItem(key);
      return value ? JSON.parse(value) : null;
    } catch {
      return null;
    }
  }

  function writeBrowserStorage(storageName, key, value) {
    try {
      const storage = window[storageName];
      storage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage may be unavailable in hardened browser modes.
    }
  }

  function removeBrowserStorage(storageName, key) {
    try {
      const storage = window[storageName];
      storage.removeItem(key);
    } catch {
      // Storage may be unavailable in hardened browser modes.
    }
  }
})();
