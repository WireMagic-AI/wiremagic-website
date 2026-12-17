/**
 * @file prepare-pages-artifact — Builds a guarded Cloudflare Pages artifact
 * @module website/scripts
 */

import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertPublicSiteTree, shouldExcludeRootEntry } from "./assert-public-site-tree.mjs";

import { validateAnnouncements } from "./announcements-contract.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_OUTPUT_DIR = ".site-dist";

const DEFAULTS = {
  staging: {
    baseUrl: "https://staging.wiremagic.ai",
    apiBaseUrl: "https://staging-api.wiremagic.ai",
    purchaseEnabled: true,
    googleLoginEnabled: false,
    purchaseMode: "sandbox",
    noindex: true,
    googleAdsEnabled: false,
    googleAdsConversionId: "",
    googleAdsDownloadLabel: ""
  },
  production: {
    baseUrl: "https://wiremagic.ai",
    apiBaseUrl: "https://api.wiremagic.ai",
    purchaseEnabled: true,
    googleLoginEnabled: false,
    purchaseMode: "live",
    noindex: false,
    googleAdsEnabled: true,
    googleAdsConversionId: "AW-18371310833",
    googleAdsDownloadLabel: "IeHMCNiTjt4cEPHpj7hE"
  }
};

const args = parseArgs(process.argv.slice(2));
const environment = args.environment ?? process.env.WIREMAGIC_SITE_ENVIRONMENT ?? "";
if (environment !== "staging" && environment !== "production") {
  throw new Error("Expected --environment staging or --environment production.");
}

const defaults = DEFAULTS[environment];
const analyticsEnabled = parseBoolean(
  args["analytics-enabled"] ?? process.env.WIREMAGIC_SITE_ANALYTICS_ENABLED,
  false
);
const amplitudeApiKey = parseAmplitudeApiKey(
  args["amplitude-api-key"] ?? process.env.WIREMAGIC_SITE_AMPLITUDE_API_KEY,
  analyticsEnabled
);
const siteRelease = parseSiteRelease(
  args["site-release"] ?? process.env.WIREMAGIC_SITE_RELEASE ?? "local"
);
if (analyticsEnabled && siteRelease === "local") {
  throw new Error("analyticsEnabled=true requires a Git commit siteRelease.");
}
const config = {
  environment,
  baseUrl: parseHttpsUrl(
    args["base-url"] ?? process.env.WIREMAGIC_SITE_BASE_URL ?? defaults.baseUrl,
    "base URL"
  ),
  apiBaseUrl: parseHttpsUrl(
    args["api-base-url"] ?? process.env.WIREMAGIC_SITE_API_BASE_URL ?? defaults.apiBaseUrl,
    "API base URL"
  ),
  analyticsEnabled,
  amplitudeApiKey,
  googleAdsEnabled: defaults.googleAdsEnabled,
  googleAdsConversionId: defaults.googleAdsConversionId,
  googleAdsDownloadLabel: defaults.googleAdsDownloadLabel,
  siteRelease,
  purchaseEnabled: parseBoolean(
    args["purchase-enabled"] ?? process.env.WIREMAGIC_SITE_PURCHASE_ENABLED,
    defaults.purchaseEnabled
  ),
  googleLoginEnabled: parseBoolean(
    args["google-login-enabled"] ?? process.env.WIREMAGIC_SITE_GOOGLE_LOGIN_ENABLED,
    defaults.googleLoginEnabled
  ),
  purchaseMode:
    args["purchase-mode"] ?? process.env.WIREMAGIC_SITE_PURCHASE_MODE ?? defaults.purchaseMode,
  noindex: parseBoolean(args.noindex ?? process.env.WIREMAGIC_SITE_NOINDEX, defaults.noindex)
};

if (!config.purchaseEnabled && config.purchaseMode !== "disabled") {
  throw new Error("purchaseEnabled=false requires purchaseMode disabled.");
}
if (
  config.environment === "production" &&
  !config.purchaseEnabled &&
  process.env.WIREMAGIC_ALLOW_PRODUCTION_PURCHASE_PAUSE !== "1"
) {
  throw new Error(
    "Refusing to pause Production purchase without WIREMAGIC_ALLOW_PRODUCTION_PURCHASE_PAUSE=1."
  );
}

if (!["disabled", "sandbox", "live"].includes(config.purchaseMode)) {
  throw new Error("purchaseMode must be disabled, sandbox, or live.");
}
if (config.purchaseEnabled && config.purchaseMode === "disabled") {
  throw new Error("purchaseEnabled=true requires purchaseMode sandbox or live.");
}
if (config.environment === "staging" && config.purchaseMode !== "sandbox") {
  throw new Error("Staging purchase mode must be sandbox.");
}
if (config.environment === "production" && config.purchaseMode === "sandbox") {
  throw new Error("Production purchase mode must not be sandbox.");
}

const announcementPreview = parseBoolean(args["announcements-preview"], false);
if (announcementPreview && environment !== "staging") throw new Error("Announcement previews are staging-only.");
const announcementSource = join(ROOT, announcementPreview ? "scripts/fixtures/announcements-preview.json" : "app-content/announcements.v1.json");
const announcementBytes = await readFile(announcementSource);
validateAnnouncements(announcementBytes);

const outputDir = resolve(ROOT, args.output ?? process.env.WIREMAGIC_SITE_OUTPUT_DIR ?? DEFAULT_OUTPUT_DIR);
await assertPublicSiteTree(ROOT, shouldExcludeRootEntry);
await rm(outputDir, { force: true, recursive: true });
await mkdir(outputDir, { recursive: true });

await copyPublicSite(ROOT, outputDir);
await writeFile(join(outputDir, "app-content/announcements.v1.json"), announcementBytes);
await versionWebsiteRuntimeReferences(outputDir, config.siteRelease);
await writeSiteConfig(outputDir, config);
if (config.noindex) {
  await applyNoindexHeaders(outputDir);
  await writeFile(join(outputDir, "robots.txt"), "User-agent: *\nDisallow: /\n", "utf8");
}
await assertPublicSiteTree(outputDir);

console.log(
  JSON.stringify({
    event: "wiremagic_site_artifact_prepared",
    output: relative(ROOT, outputDir),
    environment: config.environment,
    baseUrl: config.baseUrl,
    apiBaseUrl: config.apiBaseUrl,
    analyticsEnabled: config.analyticsEnabled,
    googleAdsEnabled: config.googleAdsEnabled,
    siteRelease: config.siteRelease,
    purchaseEnabled: config.purchaseEnabled,
    purchaseMode: config.purchaseMode,
    noindex: config.noindex
  })
);

async function copyPublicSite(sourceDir, outputDir) {
  const entries = await readdir(sourceDir, { withFileTypes: true });
  await Promise.all(
    entries
      .filter((entry) => !shouldExcludeRootEntry(entry.name))
      .map((entry) =>
        cp(join(sourceDir, entry.name), join(outputDir, entry.name), {
          dereference: false,
          recursive: true
        })
      )
  );
}

async function versionWebsiteRuntimeReferences(directory, siteRelease) {
  const entries = await readdir(directory, { withFileTypes: true });
  await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        await versionWebsiteRuntimeReferences(path, siteRelease);
        return;
      }
      if (!entry.isFile() || !entry.name.endsWith(".html")) return;
      const html = await readFile(path, "utf8");
      await writeFile(
        path,
        html.replace(
          /assets\/(site-config|analytics|site|purchase-pricing|purchase-flow|pricing-locale|account-devices|desktop-login|site-language|commerce-locale|commerce-messages)\.js(?:\?v=[^"'\s<>]*)?/gu,
          (_match, asset) => `assets/${asset}.js?v=${encodeURIComponent(siteRelease)}`
        ).replace(
          /assets\/([\w-]+)\.css(?:\?v=[^"'\s<>]*)?/gu,
          (_match, asset) => `assets/${asset}.css?v=${encodeURIComponent(siteRelease)}`
        ),
        "utf8"
      );
    })
  );
}

async function writeSiteConfig(outputDir, config) {
  await mkdir(join(outputDir, "assets"), { recursive: true });
  const body = `/**
 * @file site-config — Deployment-generated website runtime configuration
 * @module website/assets
 */

window.WIREMAGIC_SITE_CONFIG = Object.freeze(${JSON.stringify(config, null, 2)});\n`;
  await writeFile(join(outputDir, "assets", "site-config.js"), body, "utf8");
}

async function applyNoindexHeaders(outputDir) {
  const headersPath = join(outputDir, "_headers");
  const headers = await readFile(headersPath, "utf8");
  if (headers.includes("X-Robots-Tag:")) return;
  await writeFile(
    headersPath,
    headers.replace("/*\n", "/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n"),
    "utf8"
  );
}

function parseArgs(rawArgs) {
  const parsed = {};
  for (let index = 0; index < rawArgs.length; index += 1) {
    const arg = rawArgs[index];
    if (!arg?.startsWith("--")) {
      throw new Error(`Unexpected argument: ${arg}`);
    }
    const key = arg.slice(2);
    const next = rawArgs[index + 1];
    if (next === undefined || next.startsWith("--")) {
      parsed[key] = "true";
      continue;
    }
    parsed[key] = next;
    index += 1;
  }
  return parsed;
}

function parseHttpsUrl(value, label) {
  const parsed = new URL(value);
  if (parsed.protocol !== "https:") {
    throw new Error(`${label} must use https.`);
  }
  return parsed.toString().replace(/\/$/u, "");
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === "") return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes"].includes(normalized)) return true;
  if (["0", "false", "no"].includes(normalized)) return false;
  throw new Error(`Invalid boolean value: ${value}`);
}

function parseAmplitudeApiKey(value, required) {
  const normalized = String(value ?? "").trim();
  if (!normalized && !required) return "";
  if (!/^[a-f0-9]{32}$/iu.test(normalized)) {
    throw new Error("analyticsEnabled=true requires a valid 32-character Amplitude API key.");
  }
  return normalized;
}

function parseSiteRelease(value) {
  const normalized = String(value).trim();
  if (!/^(?:local|[a-f0-9]{40,64})$/iu.test(normalized)) {
    throw new Error("siteRelease must be local or a 40-64 character Git commit hash.");
  }
  return normalized;
}
