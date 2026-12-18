import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PAGE_PATHS = [
  "404.html",
  "about/index.html",
  "account/index.html",
  "balsamiq-desktop-replacement/index.html",
  "billing/cancel/index.html",
  "billing/success/index.html",
  "contact/index.html",
  "download/index.html",
  "index.html",
  "pricing/index.html",
  "privacy/index.html",
  "purchase/index.html",
  "refund/index.html",
  "terms/index.html"
];

test("robots.txt excludes Cloudflare-managed crawler endpoints", async () => {
  const robots = await readFile(resolve(ROOT, "robots.txt"), "utf8");

  assert.match(robots, /^Disallow: \/cdn-cgi\/$/m);
  assert.match(robots, /^Sitemap: https:\/\/wiremagic\.ai\/sitemap\.xml$/m);
});

test("indexable pages identify their canonical URL, including previews shared from ads", async () => {
  const sitemap = await readFile(resolve(ROOT, "sitemap.xml"), "utf8");
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/gu)].map(match => match[1]);
  assert.ok(urls.length);
  assert.equal(new Set(urls).size, urls.length);
  for (const url of urls) {
    const { pathname } = new URL(url);
    assert.equal(url, `https://wiremagic.ai${pathname}`);
    const html = await readFile(resolve(ROOT, pathname.slice(1), "index.html"), "utf8");
    const canonicals = [...html.matchAll(/<link\s+rel="canonical"\s+href="([^"]+)"/gu)];
    assert.deepEqual(canonicals.map(match => match[1]), [url], url);

    // Policy documents have a separate publication process and no Open Graph URL yet.
    if (["/privacy/", "/refund/", "/terms/"].includes(pathname)) continue;
    const graphUrls = [...html.matchAll(/<meta\s+property="og:url"\s+content="([^"]+)"/gu)];
    assert.deepEqual(graphUrls.map(match => match[1]), [url], url);
    assert.match(html, /<meta property="og:site_name" content="WireMagic"/u, url);
  }
});

test("the machine-readable product guide points to live pages and the current headline", async () => {
  const guide = await readFile(resolve(ROOT, "llms.txt"), "utf8");
  const home = await readFile(resolve(ROOT, "index.html"), "utf8");
  const headline = home.match(/<h1[^>]*>(.*?)<\/h1>/u)[1].replace(/<[^>]+>/gu, "");
  assert.ok(guide.includes(headline));
  assert.match(guide, /Signature.*one-time/iu);
  assert.doesNotMatch(guide, /coming soon|\d+ tools/iu);
  assert.ok(guide.includes("https://wiremagic.ai/#flowcharts"));
  const sitemap = await readFile(resolve(ROOT, "sitemap.xml"), "utf8");
  for (const [, link] of guide.matchAll(/\]\((https:\/\/wiremagic\.ai\/[^)]*)\)/gu)) {
    const { origin, pathname, hash } = new URL(link);
    assert.ok(sitemap.includes(`<loc>${origin}${pathname}</loc>`), link);
    if (!hash) continue;
    const page = await readFile(resolve(ROOT, pathname.slice(1), "index.html"), "utf8");
    assert.ok(page.includes(`id="${hash.slice(1)}"`), link);
  }
});

test("every page declares the responsive favicon family", async () => {
  for (const pagePath of PAGE_PATHS) {
    const absolutePagePath = resolve(ROOT, pagePath);
    const html = await readFile(absolutePagePath, "utf8");
    const head = html.match(/<head>([\s\S]*?)<\/head>/u)?.[1] ?? "";

    assert.match(head, /rel="icon"[^>]+search-favicon-96\.png[^>]+sizes="96x96"/u, pagePath);
    assert.match(head, /rel="icon"[^>]+search-favicon\.svg[^>]+sizes="any"/u, pagePath);
    assert.match(head, /rel="apple-touch-icon"[^>]+apple-touch-icon\.png[^>]+sizes="180x180"/u, pagePath);
    assert.doesNotMatch(head, /rel="(?:apple-touch-)?icon"[^>]+app-icon-512\.png/u, pagePath);

    for (const href of extractIconHrefs(head)) {
      const assetPath = href.startsWith("/")
        ? resolve(ROOT, href.slice(1))
        : resolve(dirname(absolutePagePath), href);
      await stat(assetPath);
    }
  }
});

test("favicon source is full-bleed Ink and Note without decorative effects", async () => {
  const svg = await readFile(resolve(ROOT, "assets/search-favicon.svg"), "utf8");

  assert.match(svg, /<rect width="128" height="128" fill="#1E242E" \/>/u);
  assert.match(svg, /stroke="#FFF4E6"/u);
  assert.doesNotMatch(svg, /<(?:filter|linearGradient|radialGradient)\b/u);
});

test("raster exports have the expected dimensions and no alpha channel", async () => {
  await assertOpaquePng("assets/search-favicon-96.png", 96, 96);
  await assertOpaquePng("assets/apple-touch-icon.png", 180, 180);
});

test("ICO fallback contains 16, 32, and 48 pixel entries", async () => {
  const ico = await readFile(resolve(ROOT, "favicon.ico"));

  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);

  const sizes = Array.from({ length: 3 }, (_, index) => {
    const width = ico[6 + index * 16];
    const height = ico[7 + index * 16];
    assert.equal(width, height);
    return width === 0 ? 256 : width;
  });
  assert.deepEqual(sizes, [16, 32, 48]);
});

test("home page supplies consistent WireMagic site-name signals", async () => {
  const html = await readFile(resolve(ROOT, "index.html"), "utf8");
  assert.match(html, /<meta property="og:site_name" content="WireMagic" \/>/u);

  const jsonLd = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/u)?.[1];
  assert.ok(jsonLd);
  const graph = JSON.parse(jsonLd)["@graph"];
  const website = graph.find((node) => node["@type"] === "WebSite");

  assert.equal(website.name, "WireMagic");
  assert.deepEqual(website.alternateName, ["逸笔", "wiremagic.ai"]);
  assert.equal(website.url, "https://wiremagic.ai/");
});

test("download page exposes the three signed Stable 1.3.0 targets", async () => {
  const html = await readFile(resolve(ROOT, "download/index.html"), "utf8");
  const hrefs = Array.from(
    html.matchAll(/<a\s[\s\S]*?href="(https:\/\/updates\.wiremagic\.app\/[^"]+)"[\s\S]*?data-download-platform=/gu),
    (match) => match[1]
  );

  assert.deepEqual(hrefs, [
    "https://updates.wiremagic.app/stable/mac/arm64/WireMagic-1.3.0-mac-arm64.dmg",
    "https://updates.wiremagic.app/stable/mac/x64/WireMagic-1.3.0-mac-x64.dmg",
    "https://updates.wiremagic.app/stable/win/x64/WireMagic-1.3.0-setup.exe"
  ]);
  assert.equal(Array.from(html.matchAll(/Version 1\.3\.0 ·/gu)).length, 3);
  assert.match(html, /Stable release · 1\.3\.0/u);
  assert.doesNotMatch(html, /Version 1\.0\.0|WireMagic-1\.0\.0/u);
  assert.doesNotMatch(html, /downloads are coming soon|download coming soon/iu);
  assert.match(html, /Mac 1\.0 \/ 1\.0\.1 users/u);
  assert.match(html, /Your projects and settings are kept/u);
});

test("1.0.2 retains the original AI maintenance detail with consistent version headings", async () => {
  const html = await readFile(resolve(ROOT, "changelog/index.html"), "utf8");
  const releaseEntries = Array.from(
    html.matchAll(
      /<h2>(WireMagic [^<]+)<\/h2>\s*<p class="release-date"><time datetime="(\d{4}-\d{2})">([^<]+)<\/time><\/p>/gu
    ),
    (match) => ({ heading: match[1], month: match[2], label: match[3] })
  );
  const allReleaseHeadings = Array.from(
    html.matchAll(/<h2>WireMagic [^<]+<\/h2>/gu)
  );
  assert.ok(allReleaseHeadings.length > 0);
  assert.equal(releaseEntries.length, allReleaseHeadings.length);
  for (const { heading, month, label } of releaseEntries) {
    assert.match(heading, /^WireMagic \d+\.\d+\.\d+$/u);
    assert.equal(
      label,
      new Intl.DateTimeFormat("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC"
      }).format(new Date(`${month}-01T00:00:00Z`))
    );
  }
  assert.doesNotMatch(html, /WireMagic 1\.0\.1|Update to 1\.0\.1/u);
  assert.match(html, /Start and stop AI tasks more reliably/u);
  assert.match(html, /AI gathers canvas context before drafting/u);
  assert.doesNotMatch(html, /Update to 1\.0\.2/u);
  assert.match(html, /existing local project files remain compatible/u);
  assert.match(html, /WireMagic 1\.0\.0/u);
  assert.doesNotMatch(html, /WireMagic 1\.0 &mdash;/u);
  assert.doesNotMatch(html, /Clearer update notifications|one-time manual installation/u);
  assert.doesNotMatch(html, /Updates\s+install automatically/u);
});

test("changelog keeps maintenance notes focused on user benefits", async () => {
  const html = await readFile(resolve(ROOT, "changelog/index.html"), "utf8");
  assert.match(html, /A smoother AI workflow/u);
  assert.doesNotMatch(html, /extended reasoning|no fixed speed improvement is guaranteed/u);
});

test("public offers advertise Stable availability", async () => {
  for (const pagePath of [
    "balsamiq-desktop-replacement/index.html",
    "pricing/index.html"
  ]) {
    const html = await readFile(resolve(ROOT, pagePath), "utf8");
    const jsonLd = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/u)?.[1];

    assert.ok(jsonLd, pagePath);
    assert.doesNotMatch(jsonLd, /https:\/\/schema\.org\/OutOfStock/u, pagePath);
    assert.match(jsonLd, /https:\/\/schema\.org\/InStock/u, pagePath);
  }
});

test("pricing keeps common questions collapsed and removes the obsolete trial prompt", async () => {
  const html = await readFile(resolve(ROOT, "pricing/index.html"), "utf8");
  const faq = html.match(/<div class="faq-grid">([\s\S]*?)<\/div>/u)?.[1] ?? "";
  const details = Array.from(faq.matchAll(/<details class="faq-item"([^>]*)>/gu));
  const summaries = Array.from(
    faq.matchAll(/<summary>([^<]+)<\/summary>/gu),
    (match) => match[1]
  );

  // The page was cut down to what a buyer asks before paying (Ray 2026-11-24: too much text). The
  // four questions about importing, what the AI does, sharing and choosing a plan are answered by
  // the plan cards and the help pages; the one about Classic went with the rest of the page's
  // Classic material (no one owns Classic, so the page carries nothing for owners).
  assert.equal(details.length, 4);
  assert.ok(details.every((match) => !/\bopen\b/u.test(match[1])));
  assert.deepEqual(summaries, [
    "Can I try WireMagic with my own work before paying?",
    "How do AI credits work?",
    "Can I work offline and keep local files?",
    "What happens to my work if I stop subscribing?"
  ]);
  assert.doesNotMatch(
    faq,
    /public trial|What are AI credits|Classic activation|Are taxes included/iu
  );
});

test("reversed logo reserves Note for the signature and Paper for the wordmark", async () => {
  const svg = await readFile(resolve(ROOT, "assets/wiremagic-logo-reversed.svg"), "utf8");

  assert.match(svg, /<path[^>]+stroke="#FFF4E6"[^>]*\/>/u);
  assert.match(svg, /<text[^>]+fill="#FAF9F6"[^>]*>WireMagic<\/text>/u);
  assert.doesNotMatch(svg, /<text[^>]+fill="#FFF4E6"[^>]*>WireMagic<\/text>/u);
});

function extractIconHrefs(head) {
  return Array.from(
    head.matchAll(/<link\s+rel="(?:icon|apple-touch-icon)"\s+href="([^"]+)"/gu),
    (match) => match[1]
  );
}

async function assertOpaquePng(path, expectedWidth, expectedHeight) {
  const png = await readFile(resolve(ROOT, path));
  assert.deepEqual(
    Array.from(png.subarray(0, 8)),
    [137, 80, 78, 71, 13, 10, 26, 10],
    path
  );
  assert.equal(png.readUInt32BE(16), expectedWidth, path);
  assert.equal(png.readUInt32BE(20), expectedHeight, path);
  assert.equal(png[25], 2, `${path} must be truecolor RGB without alpha`);
}
