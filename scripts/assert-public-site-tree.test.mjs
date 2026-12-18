/**
 * @file assert-public-site-tree.test — Pages artifact privacy boundary.
 * @module website/scripts
 */

import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertPublicSiteTree,
  PUBLIC_SITE_PATHS,
  shouldExcludeRootEntry
} from "./assert-public-site-tree.mjs";

const SITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURE_PATHS = ["index.html", "assets/site.js", "_headers"];
const roots = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "wiremagic-site-tree-"));
  roots.push(root);
  await mkdir(join(root, "assets"));
  await writeFile(join(root, "index.html"), "<h1>WireMagic</h1>\n");
  await writeFile(join(root, "assets", "site.js"), "window.ready = true;\n");
  await writeFile(join(root, "_headers"), "/*\n  X-Content-Type-Options: nosniff\n");
  return root;
}

test("accepts the intended public file types", async () => {
  const root = await fixture();
  await writeFile(join(root, "assets", "sample.wiremagic"), "public sample\n");
  await assert.doesNotReject(
    assertPublicSiteTree(root, () => false, [...FIXTURE_PATHS, "assets/sample.wiremagic"])
  );
});

test("the reviewed inventory exactly matches the checked-in public source tree", async () => {
  // Reviewed public files include 105 translated pages, nine English help pages, shared help styles,
  // three self-hosted fonts with their licence files, and the gallery: its index, stylesheet and
  // three pieces of five files each. The Balsamiq end-of-sale page and its stylesheet are two more.
  assert.ok(PUBLIC_SITE_PATHS.includes("assets/desktop-login.js"));
  // Three full edited BMPR exports and five optional home walkthrough files.
  assert.equal(PUBLIC_SITE_PATHS.length, 251);
  await assert.doesNotReject(assertPublicSiteTree(SITE_ROOT, shouldExcludeRootEntry));
});

test("rejects nested source maps, private files, unknown types, and unreviewed JSON", async () => {
  for (const name of [
    "site.js.map",
    ".env.production",
    "release-key.pem",
    "source.ts",
    "credentials.json",
    "extra.html"
  ]) {
    const root = await fixture();
    await writeFile(join(root, "assets", name), "private\n");
    await assert.rejects(
      assertPublicSiteTree(root, () => false, FIXTURE_PATHS),
      /Pages artifact contains/u
    );
  }
});

test("rejects a plausible private JSON file at the website root", async () => {
  const root = await fixture();
  await writeFile(join(root, "credentials.json"), '{"token":"private"}\n');
  await assert.rejects(
    assertPublicSiteTree(root, () => false, FIXTURE_PATHS),
    /unreviewed file: credentials\.json/u
  );
});

test("rejects an artifact missing an expected public file", async () => {
  const root = await fixture();
  await assert.rejects(
    assertPublicSiteTree(root, () => false, [...FIXTURE_PATHS, "assets/expected.json"]),
    /missing a reviewed public file: assets\/expected\.json/u
  );
});

test("rejects source map references even when no map file is present", async () => {
  const root = await fixture();
  await writeFile(join(root, "assets", "site.js"), "//# sourceMappingURL=site.js.map\n");
  await assert.rejects(
    assertPublicSiteTree(root, () => false, FIXTURE_PATHS),
    /references a source map/u
  );
});

test("rejects symbolic links rather than following private targets", async () => {
  const root = await fixture();
  await symlink(join(root, "index.html"), join(root, "assets", "linked.html"));
  await assert.rejects(assertPublicSiteTree(root, () => false, FIXTURE_PATHS), /symbolic link/u);
});

test("skips only entries explicitly excluded at the source root", async () => {
  const root = await fixture();
  await mkdir(join(root, "scripts"));
  await writeFile(join(root, "scripts", "private.mjs"), "private\n");
  await assert.doesNotReject(
    assertPublicSiteTree(root, (name) => name === "scripts", FIXTURE_PATHS)
  );
  await mkdir(join(root, "assets", "nested"));
  await writeFile(join(root, "assets", "nested", ".env"), "private\n");
  await assert.rejects(
    assertPublicSiteTree(root, (name) => name === "scripts", FIXTURE_PATHS),
    /hidden entry/u
  );
});
