/**
 * @file assert-public-site-tree — Reject private files and source maps before Pages publication.
 * @module website/scripts
 */

import { LOCALIZED_PATHS } from "./i18n/manifest.mjs";

import { readFile, readdir } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";

// Every path here has been reviewed as a public website asset. Adding a page or
// download sample requires an explicit inventory change in the same review.
export const PUBLIC_SITE_PATHS = Object.freeze([
  "app-content/announcements.v1.json",
  ...LOCALIZED_PATHS,
  "404.html",
  "852939da0996a983d457839431015432.txt",
  "_headers",
  "about/index.html",
  "account/index.html",
  "ai-wireframe-tool/index.html",
  "assets/account-devices.js",
  "assets/desktop-login.js",
  "assets/site-language.js",
  "assets/commerce-locale.js",
  "assets/commerce-messages.js",
  "assets/ai-wireframe.css",
  "assets/analytics.js",
  "assets/app-icon-512.png",
  "assets/apple-touch-icon.png",
  "assets/bmpr-migration.css",
  "assets/bmpr-migration/README.txt",
  "assets/bmpr-migration/account-settings-edited.wiremagic",
  "assets/bmpr-migration/account-settings-imported.wiremagic",
  "assets/bmpr-migration/account-settings-migration.bmpr",
  "assets/bmpr-migration/balsamiq-notifications.png",
  "assets/bmpr-migration/balsamiq-profile.png",
  "assets/bmpr-migration/balsamiq-team.png",
  "assets/bmpr-migration/edited-notifications.png",
  "assets/bmpr-migration/edited-profile.png",
  "assets/bmpr-migration/edited-team.png",
  "assets/bmpr-migration/migration-demo.en.vtt",
  "assets/bmpr-migration/migration-demo.mp4",
  "assets/bmpr-migration/poster.png",
  "assets/bmpr-migration/transcript.txt",
  "assets/bmpr-migration/wiremagic-notifications.png",
  "assets/bmpr-migration/wiremagic-profile.png",
  "assets/bmpr-migration/wiremagic-team.png",
  "assets/brand-refresh.css",
  "assets/checkout.css",
  "assets/download.css",
  "assets/end-of-sale.css",
  "assets/favicon-manifest.json",
  "assets/fonts/GeistMono.woff2",
  "assets/fonts/InterVariable.woff2",
  "assets/fonts/InstrumentSerif-Italic.woff2",
  "assets/fonts/InstrumentSerif-Regular.woff2",
  "assets/fonts/LICENSE-Geist.txt",
  "assets/fonts/LICENSE-InstrumentSerif.txt",
  "assets/fonts/LICENSE-Inter.txt",
  "assets/fonts/LICENSE-LXGWWenKaiLite.txt",
  "assets/fonts/LICENSE-Newsreader.txt",
  "assets/fonts/LXGWWenKaiLite-subset.woff2",
  "assets/fonts/Newsreader-Italic.woff2",
  "assets/gallery.css",
  "assets/home.css",
  "assets/ink-range.jpg",
  "assets/home.js",
  "assets/home-scene.js",
  "assets/home/built/weekend-hikes.de.jpg",
  "assets/home/built/weekend-hikes.en.jpg",
  "assets/home/built/weekend-hikes.es.jpg",
  "assets/home/built/weekend-hikes.fr.jpg",
  "assets/home/built/weekend-hikes.ja.jpg",
  "assets/home/built/weekend-hikes.pt-BR.jpg",
  "assets/home/built/weekend-hikes.zh-CN.jpg",
  "assets/home/built/weekend-hikes.zh-TW.jpg",
  "assets/home/edit-with-codex.jpg",
  "assets/home/edit-with-codex.mp4",
  "assets/home/expense-flow.mp4",
  "assets/home/expense-flow.png",
  "assets/home/expense-flow.wiremagic",
  "assets/home/lockup.png",
  "assets/home/seal.png",
  "assets/home/seal-yours.png",
  "assets/home/sketch/weekend-hikes.de.png",
  "assets/home/sketch/weekend-hikes.en.png",
  "assets/home/sketch/weekend-hikes.es.png",
  "assets/home/sketch/weekend-hikes.fr.png",
  "assets/home/sketch/weekend-hikes.ja.png",
  "assets/home/sketch/weekend-hikes.pt-BR.png",
  "assets/home/sketch/weekend-hikes.zh-CN.png",
  "assets/home/sketch/weekend-hikes.zh-TW.png",
  "assets/google-sign-in.png",
  "assets/idea-to-wireframe.jpg",
  "assets/pricing.css",
  "assets/plus-welcome-gift.webp",
  "assets/product-screenshot.png",
  "assets/purchase-flow.css",
  "assets/purchase-flow.js",
  "assets/purchase-pricing.js",
  "assets/pricing-locale.js",
  "assets/search-favicon-96.png",
  "assets/search-favicon.svg",
  "assets/site-config.js",
  "assets/site.js",
  "assets/social-preview.png",
  "assets/styles.css",
  "assets/wiremagic-homepage-ai-demo.mp4",
  "assets/wiremagic-homepage-poster.png",
  "assets/wiremagic-logo-reversed.svg",
  "assets/wiremagic-logo.svg",
  "assets/wiremagic-mark.svg",
  "assets/wiremagic-product-poster.jpg",
  "assets/wiremagic-product-walkthrough.mp4",
  "assets/wiremagic-product-walkthrough.txt",
  "balsamiq-desktop-end-of-sale/index.html",
  "balsamiq-desktop-replacement/index.html",
  "billing/cancel/index.html",
  "billing/success/index.html",
  "bmpr-import/index.html",
  "changelog/index.html",
  "contact/index.html",
  "download/index.html",
  "favicon.ico",
  "help/agent-bridge/index.html",
  "help/ai-and-your-data/index.html",
  "help/ai-basics/index.html",
  "gallery/index.html",
  "gallery/kubernetes/diagram.png",
  "gallery/kubernetes/index.html",
  "gallery/kubernetes/poster.jpg",
  "gallery/kubernetes/replay.mp4",
  "gallery/kubernetes/kubernetes-architecture.wiremagic",
  "gallery/redis/diagram.png",
  "gallery/redis/index.html",
  "gallery/redis/poster.jpg",
  "gallery/redis/replay.mp4",
  "gallery/redis/redis-architecture.wiremagic",
  "gallery/sqlite/diagram.png",
  "gallery/sqlite/index.html",
  "gallery/sqlite/poster.jpg",
  "gallery/sqlite/replay.mp4",
  "gallery/sqlite/sqlite-architecture.wiremagic",
  "help/index.html",
  "help/install-and-update/index.html",
  "help/purchase-and-account/index.html",
  "assets/help.css",
  "help/open-bmpr-files/index.html",
  "help/plans-and-view-only/index.html",
  "help/share-preview-links/index.html",
  "index.html",
  "llms.txt",
  "pricing/index.html",
  "privacy/index.html",
  "purchase/index.html",
  "refund/index.html",
  "robots.txt",
  "sitemap.xml",
  "terms/index.html"
]);

const EXCLUDED_ROOT_ENTRIES = new Set([
  ".DS_Store",
  ".dev.vars",
  ".env",
  ".git",
  ".gitignore",
  ".github",
  ".githooks",
  ".site-dist",
  ".wrangler",
  "brand.md",
  "content",
  "docs",
  "node_modules",
  "package-lock.json",
  "package.json",
  "README.md",
  "scripts"
]);

export function shouldExcludeRootEntry(name) {
  return EXCLUDED_ROOT_ENTRIES.has(name) || name.startsWith(".env.");
}

const PUBLIC_EXTENSIONS = new Set([
  ".bmpr", ".css", ".html", ".ico", ".jpg", ".js", ".json",
  ".mp4", ".png", ".svg", ".txt", ".vtt", ".webp", ".wiremagic", ".woff2", ".xml"
]);
const SOURCE_MAP_REFERENCE = /[#@]\s*sourceMappingURL\s*=/iu;

export async function assertPublicSiteTree(
  root,
  skipRootEntry = () => false,
  expectedPaths = PUBLIC_SITE_PATHS
) {
  const expected = new Set(expectedPaths);
  if (expected.size !== expectedPaths.length) {
    throw new Error("Pages public inventory contains duplicate paths.");
  }
  const found = new Set();
  async function inspect(directory, depth) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (depth === 0 && skipRootEntry(entry.name)) continue;
      const path = join(directory, entry.name);
      const displayPath = relative(root, path).split(sep).join("/");
      if (entry.isSymbolicLink()) {
        throw new Error(`Pages artifact contains a symbolic link: ${displayPath}`);
      }
      if (entry.name.startsWith(".")) {
        throw new Error(`Pages artifact contains a hidden entry: ${displayPath}`);
      }
      if (entry.isDirectory()) {
        await inspect(path, depth + 1);
        continue;
      }
      if (!entry.isFile()) {
        throw new Error(`Pages artifact contains an unsupported entry: ${displayPath}`);
      }
      if (entry.name !== "_headers" && !PUBLIC_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        throw new Error(`Pages artifact contains a disallowed file type: ${displayPath}`);
      }
      if (!expected.has(displayPath)) {
        throw new Error(`Pages artifact contains an unreviewed file: ${displayPath}`);
      }
      found.add(displayPath);
      if (/\.(?:html|js|css)$/iu.test(entry.name)) {
        const content = await readFile(path, "utf8");
        if (SOURCE_MAP_REFERENCE.test(content)) {
          throw new Error(`Pages artifact references a source map: ${displayPath}`);
        }
      }
    }
  }
  await inspect(root, 0);
  for (const expectedPath of expected) {
    if (!found.has(expectedPath)) {
      throw new Error(`Pages artifact is missing a reviewed public file: ${expectedPath}`);
    }
  }
}
