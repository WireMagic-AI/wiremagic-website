/**
 * @file site-config — Checked-in safe defaults for the public website runtime
 * @module website/assets
 */

window.WIREMAGIC_SITE_CONFIG = Object.freeze({
  environment: "production",
  baseUrl: "https://wiremagic.ai",
  apiBaseUrl: "https://api.wiremagic.ai",
  analyticsEnabled: false,
  amplitudeApiKey: "",
  siteRelease: "local",
  purchaseEnabled: false,
  purchaseMode: "disabled",
  noindex: false
});
