/**
 * @file generate-sitemap — Build canonical page entries with UTC modification dates.
 * @module website/scripts
 */
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CHECK_MODE = process.argv.includes("--check");
const SITE_URL = (process.env.SITE_URL ?? "https://wiremagic.ai").replace(
  /\/+$/,
  "",
);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITEMAP_PATH = path.join(ROOT_DIR, "sitemap.xml");
const SKIP_DIRS = new Set([".git", "assets", "node_modules", "scripts"]);

function toPosixPath(filePath) {
  return filePath.split(path.sep).join("/");
}

function findIndexPages(dir = ROOT_DIR) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) {
        return [];
      }

      return findIndexPages(absolutePath);
    }

    if (entry.isFile() && entry.name === "index.html") {
      return [absolutePath];
    }

    return [];
  });
}

function toPublicUrl(indexPath) {
  const relativePath = toPosixPath(path.relative(ROOT_DIR, indexPath));
  const route =
    relativePath === "index.html" ? "/" : `/${relativePath.replace(/index\.html$/, "")}`;

  return `${SITE_URL}${route}`;
}

function isIndexablePage(indexPath) {
  const html = readFileSync(indexPath, "utf8");
  const metaTags = html.match(/<meta\s+[^>]*>/giu) ?? [];

  return !metaTags.some(
    (tag) =>
      /name=["']robots["']/iu.test(tag) &&
      /content=["'][^"']*noindex/iu.test(tag),
  );
}

function getLastModified(indexPath) {
  const relativePath = toPosixPath(path.relative(ROOT_DIR, indexPath));

  try {
    const gitStatus = execFileSync("git", ["status", "--short", "--", relativePath], {
      cwd: ROOT_DIR,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();

    if (gitStatus) {
      return statSync(indexPath).mtime.toISOString().slice(0, 10);
    }

    const gitDate = execFileSync(
      "git",
      ["log", "-1", "--format=%cI", "--", relativePath],
      {
        cwd: ROOT_DIR,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();

    if (gitDate) {
      // Match the UTC date used for uncommitted files across local and CI time zones.
      return new Date(gitDate).toISOString().slice(0, 10);
    }
  } catch {
    // Fall back to filesystem mtime when the page is not tracked by git yet.
  }

  return statSync(indexPath).mtime.toISOString().slice(0, 10);
}

function buildSitemapXml(pages) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages
  .map(
    (page) => `  <url>
    <loc>${page.loc}</loc>
    <lastmod>${page.lastmod}</lastmod>
  </url>`,
  )
  .join("\n")}
</urlset>
`;
}

const pages = findIndexPages()
  .filter(isIndexablePage)
  .map((indexPath) => ({
    loc: toPublicUrl(indexPath),
    lastmod: getLastModified(indexPath),
  }))
  .sort((a, b) => {
    if (a.loc === `${SITE_URL}/`) return -1;
    if (b.loc === `${SITE_URL}/`) return 1;
    return a.loc.localeCompare(b.loc);
  });

const xml = buildSitemapXml(pages);

if (CHECK_MODE) {
  const currentXml = readFileSync(SITEMAP_PATH, "utf8");

  if (currentXml !== xml) {
    console.error("sitemap.xml is out of date. Run `npm run sitemap`.");
    process.exit(1);
  }

  console.log(`sitemap.xml is up to date with ${pages.length} URLs.`);
  process.exit(0);
}

writeFileSync(SITEMAP_PATH, xml, "utf8");
console.log(`Generated sitemap.xml with ${pages.length} URLs.`);
