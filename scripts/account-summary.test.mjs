/**
 * Locks the entitlement-to-copy rules on the account page. These decide what a
 * paying customer is told about their plan and which purchase paths they are
 * offered, so a silent regression here is a support or revenue problem.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const siteRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

const EXPORTED = [
  "commerceText",
  "accountPlanLabel",
  "accountStatusLabel",
  "accountStatusTone",
  "accountStatusGlyph",
  "accountPlanNote",
  "accountQuotaLabel",
  "accountQuotaAbsenceLabel",
  "isClassicAddonEntitlement",
  "canUpgradeToPro",
  "formatAccountDate",
  "billingJson",
  "billingActionForPath",
  "accountLogoutOutcome",
  "runAccountLogoutInteraction"
];

const js = await readFile(join(siteRoot, "assets/site.js"), "utf8");
const source = EXPORTED.map((name) => {
  const asyncStart = js.indexOf(`async function ${name}(`);
  const start = asyncStart >= 0 ? asyncStart : js.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `site.js no longer defines ${name}`);
  const end = js.indexOf("\n}\n", start);
  assert.notEqual(end, -1, `Could not read the body of ${name}`);
  return js.slice(start, end + 2);
}).join("\n");

const billingCalls = [];
const site = new Function(
  "billingFetch",
  `${source}\nreturn { ${EXPORTED.join(", ")} };`
)(async (path, init) => {
  billingCalls.push({ path, init });
  return { ok: true };
});

const quota = (standardRemaining, extra = {}) => ({
  standardRemaining,
  standardResetAt: "2026-08-01T00:00:00.000Z",
  ...extra
});

test("a spent balance reads as spent rather than as a plan that never had AI", () => {
  const plan = { plan: "plus", status: "active", allowedMajorVersion: "current" };
  assert.match(site.accountQuotaLabel({ ...plan, quota: quota(100) }), /^100 credits · refills /);
  assert.match(site.accountQuotaLabel({ ...plan, quota: quota(0) }), /^All credits used · refills /);
  assert.doesNotMatch(site.accountQuotaLabel({ ...plan, quota: quota(0) }), /Not included/);
});

test("advanced credits appear only when the plan grants them", () => {
  const plan = { plan: "studio", status: "active", allowedMajorVersion: "current" };
  const withAdvanced = quota(400, {
    advancedRemaining: 60,
    advancedResetAt: "2026-08-01T00:00:00.000Z"
  });
  assert.match(site.accountQuotaLabel({ ...plan, quota: withAdvanced }), /· 60 advanced ·/);
  assert.match(site.accountQuotaLabel({ ...plan, quota: quota(400) }), /^400 credits · refills /);
});

test("interrupted billing does not read the same as a plan without AI", () => {
  assert.equal(
    site.accountQuotaLabel({ plan: "plus", status: "past_due" }),
    "Paused until the payment is resolved"
  );
  assert.equal(
    site.accountQuotaLabel({ plan: "plus", status: "grace" }),
    "Paused until the payment is resolved"
  );
  assert.equal(
    site.accountQuotaLabel({ plan: "plus", status: "revoked" }),
    "Ended with the subscription"
  );
  assert.equal(
    site.accountQuotaLabel({ plan: "free", status: "active" }),
    "Not included on this plan"
  );
});

test("Classic is a one-time licence, so it is never described as a subscription", () => {
  const active = { plan: "classic", status: "active", allowedMajorVersion: 1 };
  assert.equal(site.accountQuotaLabel(active), "Not included on this plan");
  assert.match(site.accountPlanNote(active), /^Lifetime desktop license, including all future version updates/);
  assert.match(site.accountPlanNote(active), /AI credits come from Plus or Pro/);

  // Only reachable through refund or manual revocation, never through expiry.
  const revoked = { plan: "classic", status: "revoked", allowedMajorVersion: 1 };
  assert.equal(site.accountQuotaLabel(revoked), "Not included on this plan");
  assert.match(site.accountPlanNote(revoked), /Contact support/);
  assert.doesNotMatch(site.accountPlanNote(revoked), /subscription/i);
});

test("trial credits expire with the trial instead of refilling", () => {
  const trial = {
    plan: "trial",
    status: "active",
    allowedMajorVersion: "current",
    trialExpiresAt: "2026-08-12T00:00:00.000Z",
    quota: quota(20, { standardResetAt: "2026-08-12T00:00:00.000Z" })
  };
  assert.equal(site.accountQuotaLabel(trial), "20 credits");
  assert.match(site.accountPlanNote(trial), /^Trial ends /);
});

test("a Classic add-on owner keeps their Classic ownership visible and can still upgrade", () => {
  const addon = { plan: "plus", status: "active", allowedMajorVersion: 1 };
  const standard = { plan: "plus", status: "active", allowedMajorVersion: "current" };

  assert.equal(site.isClassicAddonEntitlement(addon), true);
  assert.equal(site.isClassicAddonEntitlement(standard), false);

  // The backend resolves the Pro Add-on price for add-on subscriptions, so the
  // same upgrade button serves both billing kinds.
  assert.equal(site.canUpgradeToPro(addon), true);
  assert.equal(site.canUpgradeToPro(standard), true);

  // They must not read as a plain Plus subscriber.
  assert.equal(site.accountPlanNote(addon), "Plus add-on on your Classic license.");
  assert.equal(
    site.accountPlanNote({ plan: "studio", status: "active", allowedMajorVersion: 1 }),
    "Pro add-on on your Classic license."
  );
});

test("only an active standard Plus subscription reaches the upgrade flow", () => {
  for (const status of ["past_due", "grace", "revoked", "inactive"]) {
    assert.equal(
      site.canUpgradeToPro({ plan: "plus", status, allowedMajorVersion: "current" }),
      false,
      `${status} must not be offered the upgrade`
    );
  }
  assert.equal(site.canUpgradeToPro({ plan: "studio", status: "active" }), false);
  assert.equal(site.canUpgradeToPro(undefined), false);
});

test("status drives the badge tint and the stamp glyph together", () => {
  const cases = [
    ["active", "positive", "check"],
    ["past_due", "warning", "alert"],
    ["grace", "warning", "alert"],
    ["revoked", "critical", "cross"],
    ["inactive", "neutral", "query"]
  ];
  for (const [status, tone, glyph] of cases) {
    assert.equal(site.accountStatusTone({ status }), tone);
    assert.equal(site.accountStatusGlyph({ status }), glyph);
  }
});

test("an unparseable date is dropped rather than rendered as Invalid Date", () => {
  assert.equal(site.formatAccountDate("not-a-date"), "");
  assert.equal(site.formatAccountDate(undefined), "");
  assert.equal(
    site.accountQuotaLabel({
      plan: "plus",
      status: "active",
      allowedMajorVersion: "current",
      quota: { standardRemaining: 5, standardResetAt: "not-a-date" }
    }),
    "5 credits"
  );
});

test("browser account session mutations carry exact action intent", async () => {
  assert.equal(
    site.billingActionForPath("/billing/account/login/verify"),
    "account-login-verify"
  );
  assert.equal(site.billingActionForPath("/billing/account/logout"), "account-logout");
  assert.equal(site.billingActionForPath("/billing/account/login/request"), null);
  assert.equal(site.billingActionForPath("/billing/portal/session"), null);

  billingCalls.length = 0;
  await site.billingJson("/billing/account/login/request", { email: "ray@example.com" });
  await site.billingJson("/billing/account/login/verify", {
    email: "ray@example.com",
    code: "123456"
  });
  await site.billingJson("/billing/account/logout", {});

  assert.deepEqual(
    billingCalls.map(({ path, init }) => ({ path, headers: init.headers })),
    [
      {
        path: "/billing/account/login/request",
        headers: undefined
      },
      {
        path: "/billing/account/login/verify",
        headers: { "X-WireMagic-Action": "account-login-verify" }
      },
      {
        path: "/billing/account/logout",
        headers: { "X-WireMagic-Action": "account-logout" }
      }
    ]
  );
});

test("logout outcomes only claim signed out after confirmed local cookie clearance", async () => {
  await assert.doesNotReject(async () => {
    assert.deepEqual(
      await site.accountLogoutOutcome(async () => ({ ok: true })),
      {
        renderSignedOut: true,
        analyticsOutcome: "succeeded",
        message: "Signed out.",
        tone: "neutral"
      }
    );
  });

  const localOnly = new Error("local only");
  localOnly.code = "billing_account_logout_local_only";
  localOnly.status = 503;
  assert.deepEqual(
    await site.accountLogoutOutcome(async () => {
      throw localOnly;
    }),
    {
      renderSignedOut: true,
      analyticsOutcome: "local_only",
      message: "This browser is signed out, but the account session may still be active. Contact support if you need it closed.",
      tone: "error"
    }
  );

  for (const result of [
    () => null,
    () => ({ ok: false }),
    () => {
      const error = new Error("offline");
      error.code = "billing_network_error";
      throw error;
    },
    () => {
      const error = new Error("old worker");
      error.code = "billing_account_server_error";
      error.status = 500;
      throw error;
    },
    () => {
      const error = new Error("wrong local-only status");
      error.code = "billing_account_logout_local_only";
      error.status = 500;
      throw error;
    }
  ]) {
    assert.deepEqual(
      await site.accountLogoutOutcome(async () => result()),
      {
        renderSignedOut: false,
        analyticsOutcome: "failed",
        message: "Sign-out could not be confirmed. You may still be signed in; check your connection, then refresh or try again.",
        tone: "error"
      }
    );
  }
});

test("ambiguous response loss stays conservative and permits a confirmed retry", async () => {
  let upstreamCompleted = false;
  const first = await site.accountLogoutOutcome(async () => {
    upstreamCompleted = true;
    const error = new Error("response lost");
    error.code = "billing_network_error";
    throw error;
  });
  assert.equal(upstreamCompleted, true);
  assert.equal(first.renderSignedOut, false);

  const retry = await site.accountLogoutOutcome(async () => ({ ok: true }));
  assert.equal(retry.renderSignedOut, true);
  assert.equal(retry.message, "Signed out.");
});

test("logout interaction routes messages and always restores the button", async () => {
  async function run(requestLogout) {
    const events = [];
    const outcome = await site.runAccountLogoutInteraction({
      requestLogout,
      setBusy: (busy) => events.push(["busy", busy]),
      renderSignedOut: () => events.push(["render", "signed-out"]),
      showLoginMessage: (message, tone) =>
        events.push(["login-message", message, tone]),
      showSummaryMessage: (message, tone) =>
        events.push(["summary-message", message, tone])
    });
    return { events, outcome };
  }

  const success = await run(async () => ({ ok: true }));
  assert.deepEqual(success.events, [
    ["busy", true],
    ["render", "signed-out"],
    ["login-message", "Signed out.", "neutral"],
    ["busy", false]
  ]);

  const localOnly = new Error("local only");
  localOnly.code = "billing_account_logout_local_only";
  localOnly.status = 503;
  const partial = await run(async () => {
    throw localOnly;
  });
  assert.equal(partial.outcome.renderSignedOut, true);
  assert.deepEqual(partial.events.map((event) => event[0]), [
    "busy",
    "render",
    "login-message",
    "busy"
  ]);

  const oldWorker = new Error("old worker");
  oldWorker.code = "billing_account_server_error";
  oldWorker.status = 500;
  const conservative = await run(async () => {
    throw oldWorker;
  });
  assert.equal(conservative.outcome.renderSignedOut, false);
  assert.deepEqual(conservative.events.map((event) => event[0]), [
    "busy",
    "summary-message",
    "busy"
  ]);
  assert.deepEqual(conservative.events.at(-1), ["busy", false]);

  const thrownEvents = [];
  await assert.rejects(
    site.runAccountLogoutInteraction({
      requestLogout: async () => ({ ok: true }),
      setBusy: (busy) => thrownEvents.push(["busy", busy]),
      renderSignedOut: () => {
        throw new Error("render failed");
      },
      showLoginMessage: () => undefined,
      showSummaryMessage: () => undefined
    }),
    /render failed/
  );
  assert.deepEqual(thrownEvents.at(-1), ["busy", false]);
});
