#!/usr/bin/env node
/**
 * @file sync-footers — Synchronize English and localized public footers.
 * @module website/scripts
 */
//
// The site intentionally has no build step, so every page carries its own
// copy of the footer markup. This script keeps those copies identical:
//
//   node scripts/sync-footers.mjs           # rewrite drifted footers in place
//   node scripts/sync-footers.mjs --check   # exit 1 if any page drifted
//
// Edit the template below, run the script, and every page is updated with
// depth-appropriate relative links.

import { localizedPage } from "./i18n/manifest.mjs";
import { tagline } from "./site/home-copy.mjs";
import { escapeHtml, localizedFooter } from "./i18n/render.mjs";

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const EXCLUDED_DIRS = new Set([".site-dist", "node_modules", ".git", ".wrangler"]);
const FOOTER_PATTERN = /<footer class="site-footer">[\s\S]*?<\/footer>/;

export function buildFooter(p) {
  return `<footer class="site-footer">
      <div class="container footer-grid">
        <div>
          <h2 class="footer-title">WireMagic</h2>
          <p>${escapeHtml(tagline("en"))}</p>
        </div>
        <div>
          <h3 class="footer-title">Product</h3>
          <ul class="footer-links">
            <li><a href="${p}download/">Download</a></li>
            <li><a href="${p}pricing/">Pricing</a></li>
            <li><a href="${p}help/">Help</a></li>
            <li><a href="${p}changelog/">Changelog</a></li>
          </ul>
        </div>
        <div>
          <h3 class="footer-title">Resources</h3>
          <ul class="footer-links">
            <li><a href="${p}gallery/">Gallery</a></li>
            <li><a href="${p}ai-wireframe-tool/">AI wireframe tool</a></li>
            <li>
              <a href="${p}balsamiq-desktop-replacement/"
                >Balsamiq alternative</a
              >
            </li>
            <li><a href="${p}bmpr-import/">Open BMPR files</a></li>
          </ul>
        </div>
        <div>
          <h3 class="footer-title">Company</h3>
          <ul class="footer-links">
            <li><a href="${p}about/">About</a></li>
            <li><a href="${p}contact/">Contact</a></li>
            <li><a href="${p}privacy/">Privacy Policy</a></li>
            <li><a href="${p}terms/">Terms</a></li>
            <li><a href="${p}refund/">Refund &amp; Cancellation</a></li>
          </ul>
        </div>
      </div>
      <div class="container footer-bottom">
        <p>&copy; 2026 Yibi AI LLC. All rights reserved.</p>
        <div class="footer-social-group">
          <a
            class="footer-social"
            href="https://www.youtube.com/@WireMagicAI"
            rel="noopener"
            aria-label="WireMagic on YouTube"
            ><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M23 12s0-3.85-.49-5.7a3.02 3.02 0 0 0-2.12-2.13C18.53 3.67 12 3.67 12 3.67s-6.53 0-8.39.5A3.02 3.02 0 0 0 1.49 6.3C1 8.15 1 12 1 12s0 3.85.49 5.7a3.02 3.02 0 0 0 2.12 2.13c1.86.5 8.39.5 8.39.5s6.53 0 8.39-.5a3.02 3.02 0 0 0 2.12-2.13C23 15.85 23 12 23 12Zm-13.2 3.27V8.73L15.8 12l-6 3.27Z"/></svg></a
          >
          <a
            class="footer-social footer-social--x"
            href="https://x.com/WireMagic_AI"
            rel="noopener"
            aria-label="WireMagic on X"
            ><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.41l-5.8-7.59-6.64 7.59H.47l8.6-9.83L0 1.15h7.59l5.24 6.93 6.07-6.93Zm-1.29 19.5h2.04L6.49 3.24H4.3l13.31 17.41Z"/></svg></a
          >
        </div>
      </div>
    </footer>`;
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
  if (!FOOTER_PATTERN.test(html)) {
    skipped.push(rel);
    continue;
  }
  const depth = rel.split(sep).length - 1;
  const prefix = depth === 0 ? "./" : "../".repeat(depth);
  const localized = localizedPage(dirname(rel).split(sep).join("/"));
  const expected = localized ? localizedFooter(localized.code) : buildFooter(prefix);
  const updated = html.replace(FOOTER_PATTERN, expected);
  if (updated !== html) {
    drifted.push(rel);
    if (!checkMode) writeFileSync(page, updated);
  }
}

if (checkMode) {
  if (drifted.length > 0) {
    console.error(
      `Footer drift in ${drifted.length} page(s):\n  ${drifted.join("\n  ")}\n` +
        "Run `npm run footers` to rewrite them from the template.",
    );
    process.exit(1);
  }
  console.log("All page footers match the shared template.");
} else {
  console.log(
    drifted.length > 0
      ? `Rewrote ${drifted.length} footer(s):\n  ${drifted.join("\n  ")}`
      : "All page footers already match the shared template.",
  );
}
if (skipped.length > 0) {
  console.log(`Pages without a site footer (skipped): ${skipped.join(", ")}`);
}

}
