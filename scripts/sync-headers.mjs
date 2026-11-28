#!/usr/bin/env node
/**
 * @file sync-headers — Synchronize English and localized public navigation.
 * @module website/scripts
 */
//
// Like sync-footers.mjs: the site has no build step, so every page carries a
// copy of the header. This script rewrites them from one template with
// depth-appropriate links, per-section aria-current, and per-page CTA
// overrides (account, download, purchase, and billing pages intentionally use
// a different call to action).
//
//   node scripts/sync-headers.mjs           # rewrite drifted headers
//   node scripts/sync-headers.mjs --check   # exit 1 if any page drifted

import { localizedPage, PRIMARY_NAV } from "./i18n/manifest.mjs";
import { languageMenu, localizedHeader, copy } from "./i18n/render.mjs";

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const EXCLUDED_DIRS = new Set([".site-dist", "node_modules", ".git", ".wrangler"]);
const HEADER_PATTERN = /<header class="site-header"[\s\S]*?<\/header>/;

// Pages whose header CTA intentionally differs from the standard Download
// button, keyed by page directory.
const CTA_OVERRIDES = {
  account: () =>
    `<a
            class="button button-primary button-small header-cta"
            href="../pricing/"
            >View pricing</a
          >`,
  download: () =>
    `<a
            class="button button-primary button-small header-cta"
            href="./"
            aria-current="page"
            >Download</a
          >`,
  purchase: () =>
    `<a
            class="button button-primary button-small header-cta"
            href="mailto:support@wiremagic.ai?subject=WireMagic%20purchase"
            >Contact support</a
          >`,
  "billing/cancel": () =>
    `<a
            class="button button-primary button-small header-cta"
            href="mailto:support@wiremagic.ai?subject=WireMagic%20checkout"
            >Contact support</a
          >`,
  "billing/success": () =>
    `<a
            class="button button-primary button-small header-cta"
            href="mailto:support@wiremagic.ai?subject=WireMagic%20checkout"
            >Contact support</a
          >`,
};

function relHref(pageDir, targetDir) {
  const rel = posix.relative(pageDir, targetDir);
  if (rel === "") return "./";
  return rel.startsWith("..") ? `${rel}/` : `./${rel}/`;
}

function buildNav(pageDir) {
  return PRIMARY_NAV.map(([key, section]) => {
    const label = copy.en.common[key];
    const inSection =
      section === ""
        ? pageDir === ""
        : pageDir === section || pageDir.startsWith(`${section}/`);
    const current = inSection ? ' aria-current="page"' : "";
    return `          <a href="${relHref(pageDir, section)}"${current}>${label}</a>`;
  }).join("\n");
}

function standardCta(pageDir) {
  const d = relHref(pageDir, "download");
  return `<a
            class="button button-primary button-small header-cta"
            href="${d}"
            data-purchase-cta
            data-purchase-href="${d}"
            data-purchase-label="Download"
            data-early-access-href="${d}"
            data-early-access-label="Download"
            >Download</a
          >`;
}

export function buildHeader(pageDir) {
  const localized = localizedPage(pageDir);
  if (localized) return localizedHeader(localized.code, localized.route);
  const home = relHref(pageDir, "");
  const assets = home === "./" ? "./assets/" : `${home}assets/`;
  const cta = (CTA_OVERRIDES[pageDir] ?? standardCta)(pageDir);
  return `<header class="site-header" data-site-header data-open="false">
      <div class="header-inner">
        <a class="brand" href="${home}" aria-label="WireMagic home">
          <span class="brand-icon" aria-hidden="true"
            ><img src="${assets}wiremagic-mark.svg" alt=""
          /></span>
          <span class="brand-word">WireMagic</span>
        </a>
        <nav class="site-nav" id="site-nav" aria-label="Primary" data-site-nav>
${buildNav(pageDir)}
        </nav>
        <div class="header-actions">
          ${languageMenu("en", pageDir)}
          ${cta}
          <button
            class="nav-toggle"
            type="button"
            aria-expanded="false"
            aria-controls="site-nav"
            aria-label="Open navigation"
            data-nav-toggle
          >
            <span></span><span></span><span></span>
          </button>
        </div>
      </div>
    </header>`;
}

function collectPages(dir, pages = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRS.has(entry.name)) collectPages(join(dir, entry.name), pages);
    } else if (entry.name === "index.html") {
      pages.push(join(dir, entry.name));
    }
  }
  return pages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
const checkMode = process.argv.includes("--check");
const drifted = [];
const skipped = [];

for (const page of collectPages(ROOT).sort()) {
  const rel = relative(ROOT, page);
  const html = readFileSync(page, "utf8");
  if (!HEADER_PATTERN.test(html)) {
    skipped.push(rel);
    continue;
  }
  const pageDir = dirname(rel) === "." ? "" : dirname(rel).split(sep).join("/");
  const updated = html.replace(HEADER_PATTERN, buildHeader(pageDir));
  if (updated !== html) {
    drifted.push(rel);
    if (!checkMode) writeFileSync(page, updated);
  }
}

if (checkMode) {
  if (drifted.length > 0) {
    console.error(
      `Header drift in ${drifted.length} page(s):\n  ${drifted.join("\n  ")}\n` +
        "Run `npm run headers` to rewrite them from the template.",
    );
    process.exit(1);
  }
  console.log("All page headers match the shared template.");
} else {
  console.log(
    drifted.length > 0
      ? `Rewrote ${drifted.length} header(s):\n  ${drifted.join("\n  ")}`
      : "All page headers already match the shared template.",
  );
}
if (skipped.length > 0) {
  console.log(`Pages without a site header (skipped): ${skipped.join(", ")}`);
}

}
