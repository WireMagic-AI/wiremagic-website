#!/usr/bin/env node
// Notify IndexNow-participating search engines (Bing, Yandex, and others)
// after a production deploy. Submitting to api.indexnow.org propagates to
// every participating engine.
//
// The site's IndexNow key lives at the repo root as <key>.txt (32 hex chars)
// and is served publicly at https://wiremagic.ai/<key>.txt — that public
// availability is how IndexNow verifies domain ownership. The URL list comes
// from sitemap.xml, so only public indexable pages are submitted.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOST = "wiremagic.ai";
const ENDPOINT = "https://api.indexnow.org/indexnow";

const keyFile = readdirSync(ROOT).find((name) => /^[0-9a-f]{32}\.txt$/.test(name));
if (!keyFile) {
  console.error("No IndexNow key file (<32-hex>.txt) found at the site root.");
  process.exit(1);
}
const key = readFileSync(join(ROOT, keyFile), "utf8").trim();
if (key !== keyFile.replace(/\.txt$/, "")) {
  console.error("IndexNow key file content does not match its file name.");
  process.exit(1);
}

const sitemap = readFileSync(join(ROOT, "sitemap.xml"), "utf8");
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
if (urlList.length === 0) {
  console.error("sitemap.xml contains no <loc> entries.");
  process.exit(1);
}

const payload = {
  host: HOST,
  key,
  keyLocation: `https://${HOST}/${keyFile}`,
  urlList,
};

const response = await fetch(ENDPOINT, {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify(payload),
});

if (response.ok) {
  console.log(`IndexNow accepted ${urlList.length} URLs (HTTP ${response.status}).`);
} else {
  const body = await response.text().catch(() => "");
  console.error(`IndexNow submission failed: HTTP ${response.status} ${body}`.trim());
  process.exit(1);
}
