/**
 * Renders the account summary panel against fixture entitlements so the signed-in
 * states can be reviewed in a browser without a live account.
 *
 * Usage: node scripts/account-summary-preview.mjs [--open]
 */

import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const siteRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

const CASES = [
  {
    title: "Plus, healthy",
    note: "the common case — one changing number, a refill date, one upgrade path",
    account: { email: "ray@wiremagic.ai" },
    entitlement: {
      plan: "plus",
      status: "active",
      deviceLimit: 2,
      quota: { standardRemaining: 100, standardResetAt: "2026-08-01T00:00:00.000Z" }
    }
  },
  {
    title: "Plus, credits exhausted",
    note: "used to read “Not included”, which sounded like the plan never had AI",
    account: { email: "ray@wiremagic.ai" },
    entitlement: {
      plan: "plus",
      status: "active",
      deviceLimit: 2,
      quota: { standardRemaining: 0, standardResetAt: "2026-08-01T00:00:00.000Z" }
    }
  },
  {
    title: "Pro",
    note: "advanced credits appear only when the plan grants them; no upgrade button, so View plans returns",
    account: { email: "ray@wiremagic.ai" },
    entitlement: {
      plan: "studio",
      status: "active",
      deviceLimit: 5,
      quota: {
        standardRemaining: 400,
        standardResetAt: "2026-08-01T00:00:00.000Z",
        advancedRemaining: 60,
        advancedResetAt: "2026-08-01T00:00:00.000Z"
      }
    }
  },
  {
    title: "Trial",
    note: "the end date was previously nowhere on the page",
    account: { email: "ray@wiremagic.ai" },
    entitlement: {
      plan: "trial",
      status: "active",
      deviceLimit: 1,
      trialExpiresAt: "2026-08-12T00:00:00.000Z",
      quota: { standardRemaining: 20, standardResetAt: "2026-08-12T00:00:00.000Z" }
    }
  },
  {
    title: "Payment past due",
    note: "warning tint and an instruction that names the button to press",
    account: { email: "ray@wiremagic.ai" },
    entitlement: { plan: "plus", status: "past_due", deviceLimit: 2 }
  },
  {
    title: "Grace period",
    note: "says how long access lasts rather than only that something is wrong",
    account: { email: "ray@wiremagic.ai" },
    entitlement: {
      plan: "plus",
      status: "grace",
      deviceLimit: 2,
      offlineGraceUntil: "2026-08-04T00:00:00.000Z"
    }
  },
  {
    title: "Classic",
    note: "a one-time perpetual license, so no renewal date and no AI credits — the note points at where AI comes from",
    account: { email: "ray@wiremagic.ai" },
    entitlement: {
      plan: "classic",
      status: "active",
      deviceLimit: 3,
      allowedMajorVersion: 1
    }
  },
  {
    title: "Classic + Plus add-on",
    note: "reads as an add-on rather than a plain Plus; Upgrade to Pro moves them onto the Pro Add-on price",
    account: { email: "ray@wiremagic.ai" },
    entitlement: {
      plan: "plus",
      status: "active",
      deviceLimit: 3,
      allowedMajorVersion: 1,
      quota: { standardRemaining: 100, standardResetAt: "2026-08-01T00:00:00.000Z" }
    }
  },
  {
    title: "Subscription revoked",
    note: "the old page said “Editing: View-only” here, duplicating the status",
    account: { email: "ray@wiremagic.ai" },
    entitlement: { plan: "plus", status: "revoked", deviceLimit: 0 }
  },
  {
    title: "Classic revoked",
    note: "only reachable by refund or manual revocation, never expiry — so it must not say “start a new subscription”",
    account: { email: "ray@wiremagic.ai" },
    entitlement: { plan: "classic", status: "revoked", deviceLimit: 0 }
  },
  {
    title: "Free",
    note: "no quota at all, so AI reads as a plan boundary instead of an empty balance",
    account: { email: "ray@wiremagic.ai" },
    entitlement: { plan: "free", status: "active", deviceLimit: 0 }
  }
];

async function main() {
  const [accountHtml, siteJs] = await Promise.all([
    readFile(join(siteRoot, "account/index.html"), "utf8"),
    readFile(join(siteRoot, "assets/site.js"), "utf8")
  ]);

  const panel = extractSummaryPanel(accountHtml);
  const helpers = extractHelpers(siteJs);

  const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Account summary states</title>
<link rel="stylesheet" href="${join(siteRoot, "assets/styles.css")}" />
<style>
  body { background: var(--bg-alt); padding: 2.5rem 1.5rem 4rem; }
  .preview-wrap { max-width: 760px; margin: 0 auto; display: grid; gap: 2.25rem; }
  .preview-head h1 { font-size: 1.6rem; }
  .preview-head p { color: var(--muted); margin-top: 0.4rem; }
  .preview-case { display: grid; gap: 0.6rem; }
  .preview-case > .section-label { margin: 0; }
  .preview-case > p.note { margin: 0; color: var(--muted); font-size: 0.9rem; }
</style>
</head>
<body>
<div class="preview-wrap">
  <div class="preview-head">
    <p class="section-label">Preview</p>
    <h1>Account summary, every signed-in state</h1>
    <p>Real markup from account/index.html, real render path from site.js, fixture entitlements.</p>
  </div>
  <div id="cases"></div>
</div>
<template id="panel-template">${panel}</template>
<script>
const CASES = ${JSON.stringify(CASES, null, 2)};
${helpers}

function setText(root, selector, text) {
  const element = root.querySelector(selector);
  if (element) element.textContent = text;
}

const host = document.getElementById("cases");
const template = document.getElementById("panel-template");
const wrap = document.createElement("div");
wrap.style.display = "grid";
wrap.style.gap = "2.25rem";
// A helper missing from the extraction list would otherwise throw here and leave
// a blank page that looks like a styling problem.
try {
  for (const testCase of CASES) {
    const block = document.createElement("div");
    block.className = "preview-case";
    const label = document.createElement("p");
    label.className = "section-label";
    label.textContent = testCase.title;
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = testCase.note;
    const holder = document.createElement("div");
    holder.innerHTML = template.innerHTML;
    const panel = holder.firstElementChild;
    panel.hidden = false;
    renderAccountSummary(holder, testCase);
    block.append(label, note, holder);
    wrap.append(block);
  }
  host.append(wrap);
} catch (error) {
  const failure = document.createElement("pre");
  failure.style.color = "var(--coral-ink)";
  failure.style.whiteSpace = "pre-wrap";
  failure.textContent =
    "Preview failed to render: " + (error && error.stack ? error.stack : error);
  host.append(failure);
}
</script>
</body>
</html>`;

  const dir = await mkdtemp(join(tmpdir(), "wiremagic-account-preview-"));
  const out = join(dir, "account-summary-states.html");
  await writeFile(out, page, "utf8");
  process.stdout.write(`${out}\n`);
  if (process.argv.includes("--open")) spawn("open", [out], { stdio: "ignore" }).unref();
}

function extractSummaryPanel(html) {
  const start = html.indexOf('<article\n            class="billing-result-panel account-summary-panel"');
  if (start === -1) throw new Error("Could not find the account summary panel in account/index.html");
  const end = html.indexOf("</article>", start);
  if (end === -1) throw new Error("Unterminated account summary panel in account/index.html");
  return html.slice(start, end + "</article>".length);
}

function extractHelpers(js) {
  const names = [
    "renderAccountSummary",
    "showAccountPanel",
    "accountPlanLabel",
    "accountStatusLabel",
    "accountStatusTone",
    "accountStatusGlyph",
    "accountPlanNote",
    "accountQuotaLabel",
    "accountQuotaAbsenceLabel",
    "isClassicAddonEntitlement",
    "formatAccountDate",
    "canUpgradeToPro"
  ];
  return names
    .map((name) => {
      const start = js.indexOf(`function ${name}(`);
      if (start === -1) throw new Error(`site.js no longer defines ${name}`);
      const end = js.indexOf("\n}\n", start);
      if (end === -1) throw new Error(`Could not read the body of ${name} from site.js`);
      return js.slice(start, end + 2);
    })
    .join("\n\n");
}

await main();
