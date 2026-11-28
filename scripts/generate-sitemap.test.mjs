import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, copyFile, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("lastmod uses the same UTC day before and after a cross-timezone commit", async () => {
  const fixture = await mkdtemp(join(tmpdir(), "wiremagic-sitemap-date-"));
  try {
    await mkdir(join(fixture, "scripts"));
    await copyFile(join(ROOT, "scripts/generate-sitemap.mjs"), join(fixture, "scripts/generate-sitemap.mjs"));
    const page = join(fixture, "index.html");
    await writeFile(page, "<!doctype html><title>Example</title><h1>Example</h1>\n");
    const env = {
      ...process.env,
      SITE_URL: "https://wiremagic.ai",
      GIT_AUTHOR_NAME: "Sitemap test",
      GIT_AUTHOR_EMAIL: "sitemap@example.test",
      GIT_COMMITTER_NAME: "Sitemap test",
      GIT_COMMITTER_EMAIL: "sitemap@example.test",
      GIT_AUTHOR_DATE: "2026-09-20T02:00:00+08:00",
      GIT_COMMITTER_DATE: "2026-09-20T02:00:00+08:00"
    };
    const git = (...args) => execFileSync("git", args, { cwd: fixture, env, stdio: "pipe" });
    git("init");
    git("add", "index.html");
    git("-c", "commit.gpgsign=false", "commit", "-m", "Add example page");
    const generate = () => execFileSync(process.execPath, ["scripts/generate-sitemap.mjs"], { cwd: fixture, env });
    generate();
    const committed = await readFile(join(fixture, "sitemap.xml"), "utf8");
    assert.match(committed, /<lastmod>2026-09-19<\/lastmod>/u);

    await writeFile(page, "<!doctype html><title>Updated</title><h1>Updated</h1>\n");
    const sameUtcDay = new Date("2026-09-19T18:00:00Z");
    await utimes(page, sameUtcDay, sameUtcDay);
    generate();
    assert.equal(await readFile(join(fixture, "sitemap.xml"), "utf8"), committed);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
