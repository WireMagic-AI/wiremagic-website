/**
 * @file announcements.test — Contract, preview escaping and artifact channel isolation.
 * @module website/scripts
 */
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { validateAnnouncements, renderAnnouncementsPreview } from "./announcements-contract.mjs";
const preview = validateAnnouncements(await readFile(new URL("./fixtures/announcements-preview.json", import.meta.url)));
const bytes = (feed) => Buffer.from(JSON.stringify(feed));
test("production feed starts empty and preview is a separate valid fixture", async () => {
  const publicFeed = validateAnnouncements(await readFile(new URL("../app-content/announcements.v1.json", import.meta.url)));
  assert.deepEqual(publicFeed, { schemaVersion: 1, items: [] });
  assert.equal(preview.items.length, 1);
});
test("rejects extra authority, malformed values and missing bilingual content", () => {
  const item = preview.items[0];
  for (const changed of [
    { ...item, url: "https://evil.test" }, { ...item, action: "install" },
    { ...item, title: { en: "Missing Chinese" } }, { ...item, body: { en: "<script>x</script>", "zh-CN": "通知" } },
    { ...item, id: "../../private" }, { ...item, expiresAt: item.startsAt },
    { ...item, startsAt: "2026-02-31T00:00:00Z" },
    { ...item, minAppVersion: "1.0.6", maxAppVersion: "1.0.4" }
  ]) assert.throws(() => validateAnnouncements(bytes({ schemaVersion: 1, items: [changed] })));
  assert.throws(() => validateAnnouncements(bytes({ schemaVersion: 1, items: [item, item] })));
  assert.throws(() => validateAnnouncements(Buffer.from([0xc3, 0x28])));
  assert.throws(() => validateAnnouncements(Buffer.alloc(65_537)));
});
test("preview escapes text and carries no executable or remote resources", () => {
  const text = { ...preview.items[0], title: { en: '<script>&"', "zh-CN": "消息" } };
  const html = renderAnnouncementsPreview({ schemaVersion: 1, items: [text] });
  assert.ok(html.includes("&lt;script&gt;&amp;&quot;"));
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("href="));
});
test("Pages artifact keeps demo content staging-only and preserves the public source", async () => {
  const output = await mkdtemp(join(tmpdir(), "wiremagic-announcement-artifact-"));
  try {
    const run = (environment, demo) => execFileSync(process.execPath, ["scripts/prepare-pages-artifact.mjs", "--environment", environment, "--output", output, "--announcements-preview", demo], { cwd: new URL("..", import.meta.url), encoding: "utf8" });
    run("staging", "true");
    assert.equal(validateAnnouncements(await readFile(join(output, "app-content/announcements.v1.json"))).items.length, 1);
    assert.throws(() => run("production", "true"), /staging-only/u);
    run("production", "false");
    assert.deepEqual(validateAnnouncements(await readFile(join(output, "app-content/announcements.v1.json"))), { schemaVersion: 1, items: [] });
    assert.deepEqual(validateAnnouncements(await readFile(new URL("../app-content/announcements.v1.json", import.meta.url))), { schemaVersion: 1, items: [] });
  } finally { await rm(output, { recursive: true, force: true }); }
});
