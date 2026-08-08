/**
 * @file site — WireMagic public website account, purchase, and navigation runtime
 * @module website/assets
 */

const siteConfig = window.WIREMAGIC_SITE_CONFIG ?? {};
const purchaseEnabled = Boolean(siteConfig.purchaseEnabled);
const purchaseMode = siteConfig.purchaseMode ?? "disabled";
const apiBaseUrl =
  typeof siteConfig.apiBaseUrl === "string"
    ? siteConfig.apiBaseUrl.replace(/\/+$/u, "")
    : "";
const analytics = window.WireMagicAnalytics ?? Object.freeze({
  currentPageSurface: () => "not_found",
  flush: () => {},
  identifyAccount: () => false,
  resetAccount: () => false,
  surfaceForUrl: () => "not_found",
  track: () => false
});

const PURCHASE_INTENT_STORAGE_KEY = "wiremagic.purchaseIntentId";
const PURCHASE_PLAN_STORAGE_KEY = "wiremagic.purchasePlan";
const PURCHASE_INTERVAL_STORAGE_KEY = "wiremagic.purchaseInterval";
const PURCHASE_DISCLOSURE_VERSION = "2026-08-04.v1";
const PURCHASE_HANDOFF_TOKEN_PATTERN = /^wm_handoff_[A-Za-z0-9._-]{13,2037}$/u;
const PUBLIC_PLAN_TO_INTERNAL = {
  classic: "classic",
  plus: "plus",
  pro: "studio",
  studio: "studio"
};
const INTERNAL_PLAN_TO_PUBLIC = {
  classic: "classic",
  plus: "plus",
  studio: "pro"
};
const PRICING_INTERVAL_COPY = {
  annual: {
    plus: {
      price: "USD $10",
      billing: "/ per month, USD $120 annually"
    },
    studio: {
      price: "USD $20",
      billing: "/ per month, USD $240 annually"
    }
  },
  monthly: {
    plus: {
      price: "USD $12",
      billing: "/ per month"
    },
    studio: {
      price: "USD $24",
      billing: "/ per month"
    }
  }
};
const CLASSIC_ADDON_INTERVAL_COPY = {
  annual:
    "Classic owners can add AI & Cloud without paying twice for the desktop editor — Plus Add-on USD $6/month, billed USD $72 annually; Pro Add-on USD $14/month, billed USD $168 annually.",
  monthly:
    "Classic owners can add AI & Cloud without paying twice for the desktop editor — Plus Add-on USD $8/month; Pro Add-on USD $18/month."
};
const PURCHASE_PLAN_COPY = {
  classic: {
    name: "Classic",
    tagline: "One-time desktop license",
    price: "USD $99",
    billing: "Launch offer ends December 31, 2026 at 23:59 UTC; standard USD $129",
    points: [
      "Professional local desktop editing, yours forever",
      "Editable BMPR conversion and Alternative Versions",
      "Watermark-free PNG and PDF export",
      "5 active Share Preview Links",
      "Use on up to 2 devices",
      "AI credits sold separately"
    ]
  },
  plus: {
    name: "Plus",
    tagline: "AI-assisted wireframing",
    intervals: {
      annual: {
        price: "USD $10/mo",
        billing: "Billed USD $120 annually"
      },
      monthly: {
        price: "USD $12/mo",
        billing: "Billed USD $12 monthly"
      }
    },
    points: [
      "200 AI credits per month",
      "BMPR conversion, Alternative Versions, clean export",
      "20 active Share Preview Links",
      "Use on up to 2 devices"
    ]
  },
  studio: {
    name: "Pro",
    tagline: "Four times the AI capacity",
    intervals: {
      annual: {
        price: "USD $20/mo",
        billing: "Billed USD $240 annually"
      },
      monthly: {
        price: "USD $24/mo",
        billing: "Billed USD $24 monthly"
      }
    },
    points: [
      "Everything in Plus",
      "800 AI credits per month",
      "50 active Share Preview Links",
      "Use on up to 3 devices"
    ]
  }
};

document.documentElement.dataset.siteEnvironment =
  siteConfig.environment ?? "production";
document.documentElement.dataset.purchaseEnabled = String(purchaseEnabled);
document.documentElement.dataset.purchaseMode = purchaseMode;

initHeader();
initHeroDemo();
initPurchaseCtas();
initPricingPage();
initPurchasePage();
initBillingSuccessPage();
initBillingCancelPage();
initAccountPage();
initDownloadLinks();
initDownloadRecommendation();

function initHeader() {
  const header = document.querySelector("[data-site-header]");
  const navToggle = document.querySelector("[data-nav-toggle]");
  const navLinks = document.querySelectorAll("[data-site-nav] a");

  if (!header || !navToggle) return;

  navToggle.addEventListener("click", () => {
    const isOpen = header.getAttribute("data-open") === "true";
    header.setAttribute("data-open", String(!isOpen));
    navToggle.setAttribute("aria-expanded", String(!isOpen));
  });

  navLinks.forEach((link) => {
    link.addEventListener("click", () => {
      header.setAttribute("data-open", "false");
      navToggle.setAttribute("aria-expanded", "false");
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      header.setAttribute("data-open", "false");
      navToggle.setAttribute("aria-expanded", "false");
    }
  });
}

function initHeroDemo() {
  const heroDemo = document.querySelector("[data-hero-demo]");
  if (!(heroDemo instanceof HTMLVideoElement)) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const syncPlayback = () => {
    if (reducedMotion.matches) {
      heroDemo.pause();
      heroDemo.currentTime = 0;
      return;
    }

    heroDemo.play().catch(() => {});
  };

  syncPlayback();
  reducedMotion.addEventListener("change", syncPlayback);
}

function initPurchaseCtas() {
  document.querySelectorAll("[data-purchase-cta]").forEach((element) => {
    if (!(element instanceof HTMLAnchorElement)) return;

    const purchaseHref = element.dataset.purchaseHref;
    const earlyAccessHref = element.dataset.earlyAccessHref ?? element.href;
    if (purchaseEnabled && purchaseHref) {
      element.href = appendPurchaseHandoffToken(purchaseHref, readPurchaseHandoffToken());
      setCtaLabel(element, element.dataset.purchaseLabel ?? "Buy WireMagic");
    } else {
      element.href = earlyAccessHref;
      setCtaLabel(element, element.dataset.earlyAccessLabel ?? element.textContent ?? "");
    }

    element.addEventListener("click", () => {
      analytics.track("website.cta_clicked", purchaseCtaAnalyticsProperties(element));
    });
  });
}

function purchaseCtaAnalyticsProperties(element) {
  const targetSurface = analytics.surfaceForUrl(element.href);
  const selection = purchaseSelectionFromHref(element.dataset.purchaseHref ?? element.href);
  return {
    sourceSurface: analytics.currentPageSurface(),
    targetSurface,
    ctaAction: purchaseCtaAction(targetSurface, purchaseEnabled),
    purchaseEnabled,
    ...(selection.plan ? { plan: selection.plan } : {}),
    ...(selection.billingInterval ? { billingInterval: selection.billingInterval } : {})
  };
}

function purchaseCtaAction(targetSurface, isPurchaseEnabled) {
  if (targetSurface === "purchase" && isPurchaseEnabled) return "purchase";
  if (targetSurface === "download") return "download";
  return undefined;
}

function purchaseSelectionFromHref(href) {
  try {
    const url = new URL(href, window.location.href);
    const plan = normalizePlanCode(url.searchParams.get("plan"));
    const interval = url.searchParams.get("interval");
    return {
      plan,
      billingInterval: ["monthly", "annual"].includes(interval) ? interval : null
    };
  } catch {
    return { plan: null, billingInterval: null };
  }
}

function setCtaLabel(element, label) {
  const labelElement = element.querySelector("[data-purchase-cta-label]");
  if (labelElement) {
    labelElement.textContent = label;
    return;
  }
  element.textContent = label;
}

function initPricingPage() {
  const page = document.querySelector("[data-pricing-page]");
  if (!page) return;

  const intervalInputs = page.querySelectorAll("input[name='pricingInterval']");
  const handoffToken = readPurchaseHandoffToken();
  const updatePricing = () => {
    const interval = selectedPricingInterval(page);
    page.setAttribute("data-pricing-interval", interval);

    page.querySelectorAll("[data-purchase-href]").forEach((link) => {
      if (!(link instanceof HTMLAnchorElement)) return;
      const baseHref = link.dataset.purchaseHref;
      if (!baseHref) return;
      const url = new URL(baseHref, window.location.href);
      if (url.searchParams.get("plan") !== "classic") return;
      const href = appendPurchaseHandoffToken(baseHref, handoffToken);
      if (purchaseEnabled) link.href = href;
    });

    ["plus", "studio"].forEach((plan) => {
      const copy = PRICING_INTERVAL_COPY[interval][plan];
      setText(page, `[data-plan-price='${plan}']`, copy.price);
      setText(page, `[data-plan-billing='${plan}']`, copy.billing);

      page.querySelectorAll(`[data-plan-link='${plan}']`).forEach((link) => {
        if (!(link instanceof HTMLAnchorElement)) return;
        const href = appendPurchaseHandoffToken(
          `../purchase/?plan=${publicPlanSlug(plan)}&interval=${interval}`,
          handoffToken
        );
        link.dataset.purchaseHref = href;
        if (purchaseEnabled) link.href = href;
      });
    });
    setText(page, "[data-addon-pricing-copy]", CLASSIC_ADDON_INTERVAL_COPY[interval]);
  };

  intervalInputs.forEach((input) => {
    input.addEventListener("change", () => {
      updatePricing();
      analytics.track("website.pricing_interval_changed", {
        billingInterval: selectedPricingInterval(page)
      });
    });
    input.addEventListener("input", updatePricing);
  });
  window.addEventListener("pageshow", updatePricing);
  updatePricing();
}

function selectedPricingInterval(page) {
  const selected = page.querySelector("input[name='pricingInterval']:checked");
  if (selected instanceof HTMLInputElement && selected.value === "monthly") {
    return "monthly";
  }
  return "annual";
}

function initPurchasePage() {
  const page = document.querySelector("[data-purchase-page]");
  if (!page) return;

  const form = page.querySelector("[data-purchase-form]");
  const submitButton = page.querySelector("[data-purchase-submit]");
  const message = page.querySelector("[data-purchase-message]");
  const disabledNotice = page.querySelector("[data-purchase-disabled]");
  if (!(form instanceof HTMLFormElement)) return;

  const updateSelection = () => {
    const plan = selectedPlanValue(form);
    const isSubscription = plan !== "classic";
    page.setAttribute("data-selected-plan", plan);

    page.querySelectorAll("[data-subscription-only]").forEach((element) => {
      if (!(element instanceof HTMLElement)) return;
      element.hidden = !isSubscription;
    });
    form.querySelectorAll("input[name='interval']").forEach((element) => {
      if (element instanceof HTMLInputElement) element.disabled = !isSubscription;
    });

    const summary = page.querySelector("[data-purchase-summary]");
    if (summary) {
      summary.textContent = purchaseSummaryText({
        plan,
        interval: selectedRadioValue(form, "interval") ?? "annual"
      });
    }

    const renewal = page.querySelector("[data-purchase-renewal]");
    if (renewal) {
      renewal.textContent = purchaseRenewalText({
        plan,
        interval: selectedRadioValue(form, "interval") ?? "annual"
      });
    }

    updateSelectedPlanPanel(page, {
      plan,
      interval: selectedRadioValue(form, "interval") ?? "annual"
    });
  };

  form.querySelectorAll("input[name='interval']").forEach((input) => {
    input.addEventListener("change", updateSelection);
  });
  applyPurchaseQueryDefaults(form);
  updateSelection();

  if (!purchaseEnabled) {
    setFormDisabled(form, true);
    if (disabledNotice instanceof HTMLElement) disabledNotice.hidden = false;
    showMessage(
      message,
      "Online purchases and downloads are not open yet. No payment will be collected.",
      "neutral"
    );
    return;
  }

  setFormDisabled(form, false);
  if (disabledNotice instanceof HTMLElement) disabledNotice.hidden = true;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = purchasePayload(form);
    if (payload.kind === "error") {
      trackPurchaseFlowFailure("form_validation", {
        plan: selectedPlanValue(form),
        interval: selectedRadioValue(form, "interval")
      });
      showMessage(message, payload.message, "error");
      return;
    }

    setButtonBusy(submitButton, true, "Opening secure checkout...");
    showMessage(message, "Preparing secure checkout...", "neutral");

    try {
      await runPurchaseCheckout(payload.value);
    } catch (error) {
      showMessage(message, billingErrorMessage(error), "error");
      setButtonBusy(submitButton, false);
    }
  });
}

async function runPurchaseCheckout(payload) {
  let startResult;
  try {
    startResult = await billingJson("/billing/purchase/start", {
      plan: payload.plan,
      ...(payload.interval ? { interval: payload.interval } : {}),
      ...(payload.handoffToken ? { handoffToken: payload.handoffToken } : {}),
      email: payload.email,
      emailConfirmation: payload.emailConfirmation,
      disclosure: payload.disclosure
    });
  } catch (error) {
    trackPurchaseFlowFailure("purchase_start", payload, error);
    throw error;
  }

  rememberPurchase({
    purchaseIntentId: startResult.purchaseIntentId,
    plan: payload.plan,
    interval: payload.interval
  });
  analytics.track(
    "website.purchase_form_accepted",
    purchasePlanAnalyticsProperties(payload)
  );

  let checkoutResult;
  try {
    checkoutResult = await billingJson("/billing/checkout/session", {
      plan: payload.plan,
      ...(payload.interval ? { interval: payload.interval } : {})
    });
    if (
      typeof checkoutResult.url !== "string" ||
      !isStripeCheckoutUrl(checkoutResult.url)
    ) {
      throw billingError("billing_checkout_invalid_url");
    }
  } catch (error) {
    trackPurchaseFlowFailure("checkout_session", payload, error);
    throw error;
  }

  analytics.track(
    "website.checkout_redirected",
    purchasePlanAnalyticsProperties(payload)
  );
  analytics.flush();
  window.location.assign(checkoutResult.url);
}

function trackPurchaseFlowFailure(failureStage, selection, error) {
  analytics.track("website.purchase_flow_failed", {
    failureStage,
    failureCategory:
      failureStage === "form_validation"
        ? "validation"
        : analyticsFailureCategory(error),
    ...purchasePlanAnalyticsProperties(selection)
  });
}

function initBillingSuccessPage() {
  const page = document.querySelector("[data-billing-success-page]");
  if (!page) return;

  initDesktopOpenButton(page);
  const params = new URLSearchParams(window.location.search);
  const purchaseIntentId =
    params.get("purchaseIntentId") ??
    params.get("purchase_intent") ??
    readSessionValue(PURCHASE_INTENT_STORAGE_KEY);

  setSuccessPlanLabel(page);

  if (!purchaseIntentId) {
    renderPurchaseStatus(page, {
      status: "unknown",
      title: "We cannot confirm this purchase in this browser",
      copy:
        "The payment may still be complete, but this page is missing the purchase details needed for an automatic status check. Check your Stripe receipt email or contact support."
    });
    return;
  }

  pollPurchaseStatus(page, purchaseIntentId);
}

function initDesktopOpenButton(page) {
  const button = page.querySelector("[data-open-desktop-app]");
  const hint = page.querySelector("[data-open-desktop-hint]");
  if (!(button instanceof HTMLAnchorElement)) return;

  button.href = desktopPurchaseReturnHref();
  button.addEventListener("click", () => {
    analytics.track("website.desktop_open_clicked", {
      sourceSurface: "billing_success"
    });
    if (hint instanceof HTMLElement) {
      hint.hidden = false;
      hint.textContent =
        "If WireMagic does not open, launch the desktop app and sign in with your purchase email.";
    }
  });
}

function desktopPurchaseReturnHref() {
  return "wiremagic://billing/success?source=checkout_success";
}

function initDownloadLinks() {
  document.querySelectorAll("a[data-download-platform]").forEach((element) => {
    if (!(element instanceof HTMLAnchorElement)) return;
    element.addEventListener("click", () => {
      analytics.track("website.download_clicked", {
        downloadPlatform: element.dataset.downloadPlatform,
        downloadArchitecture: element.dataset.downloadArchitecture ?? "unknown",
        downloadChannel: element.dataset.downloadChannel ?? "stable",
        sourceSurface: analytics.currentPageSurface()
      });
    });
  });
}

async function initDownloadRecommendation() {
  const target = await detectDownloadTarget(window.navigator);
  if (!target?.architecture) return;

  const card = document.querySelector(
    `[data-download-card][data-download-os='${target.platform}'][data-download-arch='${target.architecture}']`
  );
  if (!(card instanceof HTMLElement)) return;

  card.dataset.recommended = "true";
  const recommendation = card.querySelector("[data-download-recommendation]");
  if (recommendation instanceof HTMLElement) recommendation.hidden = false;
  const button = card.querySelector("a.button");
  if (button instanceof HTMLAnchorElement) {
    button.classList.remove("button-secondary");
    button.classList.add("button-primary");
  }
  card.parentElement?.prepend(card);
}

async function detectDownloadTarget(navigatorLike) {
  const userAgentData = navigatorLike?.userAgentData;
  const platform = String(
    userAgentData?.platform ?? navigatorLike?.platform ?? navigatorLike?.userAgent ?? ""
  ).toLowerCase();
  if (platform.includes("win")) return { platform: "windows", architecture: "x64" };
  if (!platform.includes("mac")) return null;

  let architecture = userAgentData?.architecture;
  if (!architecture && typeof userAgentData?.getHighEntropyValues === "function") {
    try {
      architecture = (await userAgentData.getHighEntropyValues(["architecture"]))?.architecture;
    } catch {
      architecture = undefined;
    }
  }
  const normalizedArchitecture = String(architecture ?? "").toLowerCase();
  if (["arm", "arm64", "aarch64"].includes(normalizedArchitecture)) {
    return { platform: "macos", architecture: "arm64" };
  }
  if (["x86", "x86_64", "amd64"].includes(normalizedArchitecture)) {
    return { platform: "macos", architecture: "x64" };
  }
  return { platform: "macos", architecture: null };
}

function initBillingCancelPage() {
  const page = document.querySelector("[data-billing-cancel-page]");
  if (!page) return;

  const retryLink = page.querySelector("[data-purchase-retry-link]");
  if (retryLink instanceof HTMLAnchorElement) {
    retryLink.href = purchaseHrefFromRememberedSelection(retryLink.getAttribute("href") ?? "../purchase/");
    retryLink.addEventListener("click", recordBillingCancelRetryAnalytics);
  }
}

function recordBillingCancelRetryAnalytics() {
  analytics.track("website.cta_clicked", {
    sourceSurface: "billing_cancel",
    targetSurface: "purchase",
    ctaAction: "purchase",
    purchaseEnabled,
    ...rememberedPurchaseAnalyticsProperties()
  });
  analytics.flush();
}

function initAccountPage() {
  const page = document.querySelector("[data-account-page]");
  if (!page) return;

  const loginForm = page.querySelector("[data-account-login-form]");
  const codeForm = page.querySelector("[data-account-code-form]");
  const summaryPanel = page.querySelector("[data-account-summary-panel]");
  const loginMessage = page.querySelector("[data-account-login-message]");
  const codeMessage = page.querySelector("[data-account-code-message]");
  const summaryMessage = page.querySelector("[data-account-summary-message]");
  const portalButton = page.querySelector("[data-account-portal]");
  const upgradeButton = page.querySelector("[data-account-upgrade-studio]");
  const logoutButton = page.querySelector("[data-account-logout]");
  const deviceManager = page.querySelector("[data-account-device-manager]");
  const deviceList = page.querySelector("[data-account-device-list]");
  const deviceStatus = page.querySelector("[data-account-device-status]");
  const deviceCount = page.querySelector("[data-account-device-count]");
  let pendingEmail = "";
  const deviceController =
    window.WireMagicAccountDevices &&
    deviceManager instanceof HTMLElement &&
    deviceList instanceof HTMLElement &&
    deviceStatus instanceof HTMLElement &&
    deviceCount instanceof HTMLElement
      ? window.WireMagicAccountDevices.createController({
          loadDevices: () => billingGet("/billing/account/devices"),
          releaseDevice: (deviceRef) =>
            billingFetch(
              "/billing/account/devices/release",
              window.WireMagicAccountDevices.deviceReleaseRequest(deviceRef)
            ),
          confirmRelease: confirmAccountDeviceRelease,
          onReleaseCompleted: (outcome, error) =>
            trackAccountAction("device_release", outcome, { error }),
          view: window.WireMagicAccountDevices.createView({
            document,
            list: deviceList,
            status: deviceStatus,
            count: deviceCount,
            platformLabel: accountDevicePlatformLabel,
            formatLastSeen: formatAccountDeviceLastSeen
          })
        })
      : null;
  const renderSignedOut = () => {
    deviceController?.reset();
    renderAccountSignedOut(page);
  };
  const renderSignedIn = async (result, identifyAnalytics = true) => {
    if (identifyAnalytics) {
      analytics.identifyAccount(result.account?.id, result.sessionExpiresAt);
    }
    deviceController?.reset();
    renderAccountSummary(page, result);
    if (deviceController) {
      try {
        await deviceController.refresh();
      } catch {
        // The account summary remains useful when device management is unavailable.
      }
    }
    focusAccountDevicesFromHash(deviceManager);
  };

  renderSignedOut();
  loadAccountSummary(renderSignedIn).catch((error) => {
    if (shouldResetAnalyticsIdentityForAccountError(error)) {
      analytics.resetAccount();
    }
    renderSignedOut();
  });

  if (loginForm instanceof HTMLFormElement) {
    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = inputValue(loginForm, "email").trim();
      if (!isPlausibleEmail(email)) {
        showMessage(loginMessage, "Enter the email used for purchase.", "error");
        return;
      }
      const submitButton = loginForm.querySelector("[data-account-login-submit]");
      setButtonBusy(submitButton, true, "Sending code...");
      showMessage(loginMessage, "Sending a login code...", "neutral");
      try {
        const result = await billingJson("/billing/account/login/request", {
          email,
          locale: currentBillingLocale()
        });
        pendingEmail = email;
        renderAccountCodeStep(page, email);
        showMessage(codeMessage, "Enter the code sent to your purchase email.", "neutral");
        const codeInput = codeForm?.querySelector("input[name='code']");
        if (codeInput instanceof HTMLInputElement && typeof result.debugCode === "string") {
          codeInput.value = result.debugCode;
          showMessage(codeMessage, "Test code filled for this environment.", "neutral");
        }
        trackAccountAction("login_code_request", "succeeded");
      } catch (error) {
        trackAccountAction("login_code_request", "failed", { error });
        showMessage(loginMessage, billingErrorMessage(error), "error");
      } finally {
        setButtonBusy(submitButton, false, "Send login code");
      }
    });
  }

  if (codeForm instanceof HTMLFormElement) {
    codeForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const code = inputValue(codeForm, "code").trim();
      const email = pendingEmail || inputValue(codeForm, "email").trim();
      if (!isPlausibleEmail(email) || !/^[0-9]{6}$/u.test(code)) {
        showMessage(codeMessage, "Enter the 6-digit code from your email.", "error");
        return;
      }
      const submitButton = codeForm.querySelector("[data-account-code-submit]");
      setButtonBusy(submitButton, true, "Signing in...");
      try {
        const result = await billingJson("/billing/account/login/verify", { email, code });
        recordLoginVerifyAnalytics(result);
        await renderSignedIn(result, false);
      } catch (error) {
        trackAccountAction("login_verify", "failed", { error });
        showMessage(codeMessage, billingErrorMessage(error), "error");
      } finally {
        setButtonBusy(submitButton, false, "Sign in");
      }
    });
  }

  if (logoutButton instanceof HTMLButtonElement) {
    logoutButton.addEventListener("click", async () => {
      const outcome = await runAccountLogoutInteraction({
        requestLogout: () => billingJson("/billing/account/logout", {}),
        setBusy: (busy) => {
          logoutButton.disabled = busy;
        },
        renderSignedOut,
        showLoginMessage: (message, tone) => showMessage(loginMessage, message, tone),
        showSummaryMessage: (message, tone) => showMessage(summaryMessage, message, tone)
      });
      recordAccountLogoutAnalytics(outcome);
    });
  }

  if (portalButton instanceof HTMLButtonElement) {
    portalButton.addEventListener("click", async () => {
      setButtonBusy(portalButton, true, "Opening billing...");
      showMessage(summaryMessage, "Opening secure billing management...", "neutral");
      try {
        const result = await billingJson("/billing/portal/session", {});
        if (typeof result.url !== "string") throw billingError("billing_checkout_missing_url");
        trackAccountAction("billing_portal", "succeeded");
        analytics.flush();
        window.location.href = result.url;
      } catch (error) {
        trackAccountAction("billing_portal", "failed", { error });
        showMessage(summaryMessage, billingErrorMessage(error), "error");
        setButtonBusy(portalButton, false, "Manage billing");
      }
    });
  }

  if (upgradeButton instanceof HTMLButtonElement) {
    upgradeButton.addEventListener("click", async () => {
      setButtonBusy(upgradeButton, true, "Opening upgrade...");
      showMessage(summaryMessage, "Opening secure Pro upgrade...", "neutral");
      try {
        const result = await billingJson("/billing/portal/session", {
          flow: "upgrade_to_studio"
        });
        if (typeof result.url !== "string") throw billingError("billing_checkout_missing_url");
        trackAccountAction("upgrade_to_pro", "succeeded", { plan: "studio" });
        analytics.flush();
        window.location.href = result.url;
      } catch (error) {
        trackAccountAction("upgrade_to_pro", "failed", { error, plan: "studio" });
        showMessage(summaryMessage, billingErrorMessage(error), "error");
        setButtonBusy(upgradeButton, false, "Upgrade to Pro");
      }
    });
  }

  if (summaryPanel instanceof HTMLElement && page.dataset.accountState !== "signed-in") {
    summaryPanel.hidden = true;
  }
}

async function loadAccountSummary(renderSignedIn) {
  const result = await billingGet("/billing/account/me");
  await renderSignedIn(result);
}

function recordLoginVerifyAnalytics(result) {
  analytics.identifyAccount(result.account?.id, result.sessionExpiresAt);
  trackAccountAction("login_verify", "succeeded", {
    plan: result.entitlement?.plan
  });
}

function recordAccountLogoutAnalytics(outcome) {
  trackAccountAction("logout", outcome.analyticsOutcome);
  if (outcome.renderSignedOut) analytics.resetAccount();
  analytics.flush();
}

function trackAccountAction(accountAction, outcome, input = {}) {
  analytics.track("website.account_action_completed", {
    accountAction,
    outcome,
    ...(outcome === "failed"
      ? { failureCategory: analyticsFailureCategory(input.error) }
      : {}),
    ...(["classic", "plus", "studio"].includes(input.plan) ? { plan: input.plan } : {})
  });
}

function shouldResetAnalyticsIdentityForAccountError(error) {
  return (
    error?.status === 401 ||
    ["billing_auth_required", "billing_account_session_invalid"].includes(error?.code)
  );
}

function analyticsFailureCategory(error) {
  const code = typeof error?.code === "string" ? error.code : "";
  if (code.includes("rate_limited")) return "rate_limited";
  if (error?.status === 401 || error?.status === 403 || code.includes("auth")) return "auth";
  if (code.includes("network")) return "network";
  if (code.includes("not_configured") || code.includes("configuration") || code.includes("disabled")) {
    return "configuration";
  }
  if (
    code.includes("provider") ||
    code.includes("checkout") ||
    code.includes("portal") ||
    code.includes("subscription")
  ) {
    return "provider";
  }
  if (code.includes("invalid") || code.includes("missing")) return "validation";
  return "unknown";
}

function renderAccountSignedOut(page) {
  page.setAttribute("data-account-state", "signed-out");
  showAccountPanel(page, "login");
}

function renderAccountCodeStep(page, email) {
  page.setAttribute("data-account-state", "code");
  const emailInputs = page.querySelectorAll("[data-account-pending-email]");
  emailInputs.forEach((element) => {
    if (element instanceof HTMLInputElement) {
      element.value = email;
      return;
    }
    element.textContent = email;
  });
  showAccountPanel(page, "code");
}

function renderAccountSummary(page, result) {
  page.setAttribute("data-account-state", "signed-in");
  showAccountPanel(page, "summary");
  const entitlement = result.entitlement;
  setText(page, "[data-account-email]", result.account?.email ?? "");
  setText(page, "[data-account-plan]", accountPlanLabel(entitlement));
  setText(page, "[data-account-status]", accountStatusLabel(entitlement));
  setText(page, "[data-account-ai]", accountQuotaLabel(entitlement));

  const statusBadge = page.querySelector("[data-account-status]");
  if (statusBadge instanceof HTMLElement) {
    statusBadge.dataset.tone = accountStatusTone(entitlement);
  }

  const mark = page.querySelector(".account-summary-panel .billing-status-mark");
  if (mark instanceof HTMLElement) {
    mark.dataset.mark = accountStatusGlyph(entitlement);
  }

  const note = page.querySelector("[data-account-plan-note]");
  if (note instanceof HTMLElement) {
    const noteCopy = accountPlanNote(entitlement);
    note.textContent = noteCopy;
    note.hidden = noteCopy === "";
  }

  const canUpgrade = canUpgradeToPro(entitlement);
  const upgradeButton = page.querySelector("[data-account-upgrade-studio]");
  if (upgradeButton instanceof HTMLButtonElement) {
    upgradeButton.hidden = !canUpgrade;
    upgradeButton.disabled = false;
    upgradeButton.textContent = "Upgrade to Pro";
  }

  // Two paths to the same place read as indecision, so the plan table only
  // appears when there is no direct upgrade to offer.
  const viewPlansLink = page.querySelector("[data-account-view-plans]");
  if (viewPlansLink instanceof HTMLElement) {
    viewPlansLink.hidden = canUpgrade;
  }
}

function showAccountPanel(page, activePanel) {
  page.querySelectorAll("[data-account-panel]").forEach((panel) => {
    if (!(panel instanceof HTMLElement)) return;
    panel.hidden = panel.dataset.accountPanel !== activePanel;
  });
}

function accountPlanLabel(entitlement) {
  switch (entitlement?.plan) {
    case "classic":
      return "Classic";
    case "plus":
      return "Plus";
    case "studio":
      return "Pro";
    case "trial":
      return "Trial";
    default:
      return "Free";
  }
}

function accountStatusLabel(entitlement) {
  switch (entitlement?.status) {
    case "active":
      return "Active";
    case "past_due":
      return "Payment needs attention";
    case "grace":
      return "Grace period";
    case "revoked":
      return "Revoked";
    default:
      return "Inactive";
  }
}

function accountStatusTone(entitlement) {
  switch (entitlement?.status) {
    case "active":
      return "positive";
    case "past_due":
    case "grace":
      return "warning";
    case "revoked":
      return "critical";
    default:
      return "neutral";
  }
}

function accountStatusGlyph(entitlement) {
  switch (accountStatusTone(entitlement)) {
    case "positive":
      return "check";
    case "warning":
      return "alert";
    case "critical":
      return "cross";
    default:
      return "query";
  }
}

function accountPlanNote(entitlement) {
  if (!entitlement) return "";
  if (entitlement.status === "past_due") {
    return "Update your payment method in Manage billing to keep paid access.";
  }
  if (entitlement.status === "grace") {
    const until = formatAccountDate(entitlement.offlineGraceUntil);
    return until
      ? `Paid access continues until ${until} while the payment is retried.`
      : "Paid access continues for a short grace period while the payment is retried.";
  }
  if (entitlement.status === "revoked") {
    // A Classic license is a one-time purchase, so it can only reach this state
    // through a refund or a manual revocation — never through expiry.
    return entitlement.plan === "classic"
      ? "This Classic license was revoked. Contact support if that looks wrong."
      : "Paid access has ended. Start a new subscription to restore it.";
  }
  if (entitlement.plan === "classic") {
    return "One-time license for this major version. AI credits come from Plus or Pro.";
  }
  if (isClassicAddonEntitlement(entitlement)) {
    return `${accountPlanLabel(entitlement)} add-on on your Classic license.`;
  }
  const trialEnds = formatAccountDate(entitlement.trialExpiresAt);
  if (entitlement.plan === "trial" && trialEnds) return `Trial ends ${trialEnds}.`;
  return "";
}

// canUseAi goes false the moment the balance hits zero, so it cannot be used to
// decide whether the plan grants AI at all — the presence of a quota can.
function accountQuotaLabel(entitlement) {
  const quota = entitlement?.quota;
  if (!quota) return accountQuotaAbsenceLabel(entitlement);
  const standard = quota.standardRemaining ?? 0;
  const advanced = quota.advancedRemaining ?? 0;
  // Trial credits expire with the trial rather than refilling, and the plan note
  // already carries that date.
  const resetsOn =
    entitlement.plan === "trial" ? "" : formatAccountDate(quota.standardResetAt);
  const refill = resetsOn ? ` · refills ${resetsOn}` : "";
  if (standard === 0 && advanced === 0) return `All credits used${refill}`;
  // "standard" only means something next to an advanced balance, and 1.0 grants
  // none, so the qualifier appears only when there is something to contrast.
  if (advanced > 0) return `${standard} standard · ${advanced} advanced${refill}`;
  return `${standard} credits${refill}`;
}

// A paid plan whose billing is interrupted still has AI in the plan, so it must
// not read the same as a plan that never included it. Classic is the exception:
// it never carried AI credits, so its billing state is irrelevant here.
function accountQuotaAbsenceLabel(entitlement) {
  if (entitlement?.plan === "classic") return "Not included on this plan";
  switch (entitlement?.status) {
    case "past_due":
    case "grace":
      return "Paused until the payment is resolved";
    case "revoked":
      return "Ended with the subscription";
    default:
      return "Not included on this plan";
  }
}

function formatAccountDate(value) {
  if (typeof value !== "string") return "";
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
    new Date(timestamp)
  );
}

function confirmAccountDeviceRelease(device) {
  const name = device.deviceName || `${accountDevicePlatformLabel(device.platform)} device`;
  return window.confirm(
    `Remove paid access from ${name}? ` +
      "The server releases its Professional device slot and revokes its attached sessions immediately. " +
      "If that computer is offline, its current local paid lease may remain until it reconnects or the lease expires. " +
      "Project files on the computer are not deleted."
  );
}

function accountDevicePlatformLabel(platform) {
  if (platform === "mac") return "macOS";
  if (platform === "windows") return "Windows";
  return "Linux";
}

function formatAccountDeviceLastSeen(value) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "recently";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(timestamp));
}

function focusAccountDevicesFromHash(deviceManager) {
  if (
    window.location.hash !== "#devices" ||
    !(deviceManager instanceof HTMLElement)
  ) return;
  deviceManager.focus({ preventScroll: true });
  deviceManager.scrollIntoView({ block: "start", behavior: "smooth" });
}

// A Classic owner's add-on subscription stays pinned to the licensed major
// version, while a standard subscription tracks "current". That is the only
// signal /billing/account/me carries that tells the two apart.
function isClassicAddonEntitlement(entitlement) {
  if (entitlement?.plan !== "plus" && entitlement?.plan !== "studio") return false;
  return typeof entitlement.allowedMajorVersion === "number";
}

// Both standard Plus and a Classic owner's Plus add-on reach the Portal upgrade
// flow; the backend picks the matching Pro price for the subscription's billing
// kind, so the same button serves both.
function canUpgradeToPro(entitlement) {
  return entitlement?.plan === "plus" && entitlement?.status === "active";
}

async function pollPurchaseStatus(page, purchaseIntentId) {
  let attempts = 0;
  const maxAttempts = 45;

  const poll = async () => {
    attempts += 1;
    try {
      const result = await billingGet(
        `/billing/purchase/${encodeURIComponent(purchaseIntentId)}/status`
      );
      renderPurchaseStatus(page, statusPresentation(result.status));
      if (isTerminalPurchaseStatus(result.status)) {
        analytics.track("website.purchase_status_resolved", {
          purchaseStatus: result.status,
          ...rememberedPurchaseAnalyticsProperties()
        });
        return;
      }
    } catch (error) {
      renderPurchaseStatus(page, {
        status: "unknown",
        title: "Purchase status is temporarily unavailable",
        copy: billingErrorMessage(error)
      });
      return;
    }

    if (attempts >= maxAttempts) {
      renderPurchaseStatus(page, {
        status: "processing",
        title: "Still processing",
        copy:
          "WireMagic is still confirming the payment. Keep your receipt email and refresh this page in a few minutes."
      });
      return;
    }

    window.setTimeout(poll, attempts < 6 ? 2000 : 5000);
  };

  renderPurchaseStatus(page, statusPresentation("processing"));
  await poll();
}

function statusPresentation(status) {
  switch (status) {
    case "active":
      return {
        status,
        title: "Your purchase is active",
        copy:
          "Use the Account page or open WireMagic and sign in with the same email used at checkout. Your plan access updates automatically."
      };
    case "ready_for_checkout":
      return {
        status,
        title: "Checkout was not completed",
        copy: "Your purchase email is saved for this checkout attempt. Return to the purchase page when you are ready."
      };
    case "checkout_created":
      return {
        status,
        title: "Waiting for checkout completion",
        copy: "If you already paid, WireMagic is waiting for Stripe to confirm the payment."
      };
    case "processing":
      return {
        status,
        title: "Finishing activation",
        copy: "Payment can take a short moment to appear in WireMagic while it is confirmed."
      };
    case "failed":
      return {
        status,
        title: "Payment did not complete",
        copy: "No paid access was activated. You can try checkout again or contact support."
      };
    case "expired":
      return {
        status,
        title: "This checkout expired",
        copy: "Start a fresh purchase when you are ready."
      };
    case "canceled":
      return {
        status,
        title: "Checkout was canceled",
        copy: "No charge was completed."
      };
    case "refunded":
      return {
        status,
        title: "This purchase was refunded",
        copy: "Paid access from this purchase is no longer active."
      };
    default:
      return {
        status: "unknown",
        title: "Purchase status is unavailable",
        copy: "Please check your receipt email or contact support."
      };
  }
}

function renderPurchaseStatus(page, presentation) {
  page.setAttribute("data-status", presentation.status);
  setText(page, "[data-success-title]", presentation.title);
  setText(page, "[data-success-copy]", presentation.copy);

  const badge = page.querySelector("[data-success-badge]");
  if (badge) badge.textContent = purchaseStatusLabel(presentation.status);
}

function purchaseStatusLabel(status) {
  switch (status) {
    case "active":
      return "Active";
    case "processing":
    case "checkout_created":
      return "Processing";
    case "ready_for_checkout":
      return "Checkout open";
    case "failed":
    case "expired":
    case "canceled":
    case "refunded":
      return "Needs attention";
    default:
      return "Status unknown";
  }
}

function isTerminalPurchaseStatus(status) {
  return ["active", "failed", "expired", "canceled", "refunded"].includes(status);
}

function rememberedPurchaseAnalyticsProperties() {
  return purchasePlanAnalyticsProperties({
    plan: normalizePlanCode(readSessionValue(PURCHASE_PLAN_STORAGE_KEY)),
    interval: readSessionValue(PURCHASE_INTERVAL_STORAGE_KEY)
  });
}

function purchasePlanAnalyticsProperties(input) {
  const plan = normalizePlanCode(input.plan) ?? input.plan;
  return {
    ...(["classic", "plus", "studio"].includes(plan) ? { plan } : {}),
    ...(plan !== "classic" && ["monthly", "annual"].includes(input.interval)
      ? { billingInterval: input.interval }
      : {})
  };
}

function isStripeCheckoutUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "checkout.stripe.com";
  } catch {
    return false;
  }
}

function setSuccessPlanLabel(page) {
  const label = page.querySelector("[data-success-plan]");
  if (!label) return;

  const plan = readSessionValue(PURCHASE_PLAN_STORAGE_KEY);
  const interval = readSessionValue(PURCHASE_INTERVAL_STORAGE_KEY);
  label.textContent = purchaseSummaryText({ plan, interval });
}

function purchasePayload(form) {
  const plan = selectedPlanValue(form);
  const interval = plan === "classic" ? null : selectedRadioValue(form, "interval") ?? "annual";
  const email = inputValue(form, "email").trim();
  const emailConfirmation = inputValue(form, "emailConfirmation").trim();
  const terms = form.elements.namedItem("terms");
  const digitalDelivery = form.elements.namedItem("digitalDelivery");

  if (!["classic", "plus", "studio"].includes(plan)) {
    return { kind: "error", message: "Choose a valid plan." };
  }
  if (plan !== "classic" && !["monthly", "annual"].includes(interval)) {
    return { kind: "error", message: "Choose monthly or annual billing." };
  }
  if (!email || !emailConfirmation) {
    return { kind: "error", message: "Enter your email address twice." };
  }
  if (!isPlausibleEmail(email) || !isPlausibleEmail(emailConfirmation)) {
    return { kind: "error", message: "Enter a valid email address." };
  }
  if (email.toLowerCase() !== emailConfirmation.toLowerCase()) {
    return { kind: "error", message: "The two email addresses do not match." };
  }
  if (!(terms instanceof HTMLInputElement) || !terms.checked) {
    return { kind: "error", message: "Accept the terms before continuing." };
  }
  if (!(digitalDelivery instanceof HTMLInputElement) || !digitalDelivery.checked) {
    return {
      kind: "error",
      message: "Acknowledge immediate digital delivery before continuing."
    };
  }

  return {
    kind: "ok",
    value: {
      plan,
      interval,
      handoffToken: form.dataset.handoffToken || null,
      email,
      emailConfirmation,
      disclosure: {
        version: PURCHASE_DISCLOSURE_VERSION,
        termsAccepted: true,
        refundPolicyAccepted: true,
        immediateDeliveryRequested: true
      }
    }
  };
}

function selectedRadioValue(form, name) {
  const selected = form.querySelector(`input[name='${name}']:checked`);
  return selected instanceof HTMLInputElement ? selected.value : null;
}

function selectedPlanValue(form) {
  const planInput = form.querySelector("input[name='plan']");
  if (planInput instanceof HTMLInputElement && planInput.value) {
    return normalizePlanCode(planInput.value);
  }
  return normalizePlanCode(selectedRadioValue(form, "plan")) ?? "plus";
}

function inputValue(form, name) {
  const input = form.elements.namedItem(name);
  return input instanceof HTMLInputElement ? input.value : "";
}

function isPlausibleEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value.trim());
}

function applyPurchaseQueryDefaults(form) {
  const params = new URLSearchParams(window.location.search);
  const plan = normalizePlanCode(params.get("plan"));
  const interval = params.get("interval");
  const handoffToken = params.get("handoff");

  if (plan) {
    const planInput = form.querySelector("input[name='plan']");
    if (planInput instanceof HTMLInputElement) {
      planInput.value = plan;
    } else {
      const radioInput = form.querySelector(`input[name='plan'][value='${plan}']`);
      if (radioInput instanceof HTMLInputElement) radioInput.checked = true;
    }
  }
  if (interval && ["monthly", "annual"].includes(interval)) {
    const intervalInput = form.querySelector(`input[name='interval'][value='${interval}']`);
    if (intervalInput instanceof HTMLInputElement) intervalInput.checked = true;
  }
  if (isPurchaseHandoffToken(handoffToken)) {
    form.dataset.handoffToken = handoffToken;
  } else {
    delete form.dataset.handoffToken;
  }
}

function readPurchaseHandoffToken() {
  const token = new URLSearchParams(window.location.search).get("handoff");
  return isPurchaseHandoffToken(token) ? token : null;
}

function isPurchaseHandoffToken(value) {
  return (
    typeof value === "string" &&
    value.length >= 24 &&
    value.length <= 2048 &&
    PURCHASE_HANDOFF_TOKEN_PATTERN.test(value)
  );
}

function appendPurchaseHandoffToken(href, handoffToken) {
  if (!handoffToken) return href;
  const url = new URL(href, window.location.href);
  url.searchParams.set("handoff", handoffToken);
  return url.toString();
}

function normalizePlanCode(value) {
  if (typeof value !== "string") return null;
  return PUBLIC_PLAN_TO_INTERNAL[value.toLowerCase()] ?? null;
}

function publicPlanSlug(plan) {
  return INTERNAL_PLAN_TO_PUBLIC[plan] ?? plan;
}

function updateSelectedPlanPanel(page, { plan, interval }) {
  const copy = PURCHASE_PLAN_COPY[plan] ?? PURCHASE_PLAN_COPY.plus;
  const intervalCopy = plan === "classic" ? copy : copy.intervals[interval] ?? copy.intervals.annual;

  setText(page, "[data-selected-plan-name]", copy.name);
  setText(page, "[data-selected-plan-tagline]", copy.tagline);
  setText(page, "[data-selected-plan-price]", intervalCopy.price);
  setText(page, "[data-selected-plan-billing]", intervalCopy.billing);

  const points = page.querySelector("[data-selected-plan-points]");
  if (points) {
    points.replaceChildren(
      ...copy.points.map((point) => {
        const item = document.createElement("li");
        item.textContent = point;
        return item;
      })
    );
  }
}

function purchaseSummaryText({ plan, interval }) {
  const normalizedPlan = normalizePlanCode(plan) ?? plan;
  if (normalizedPlan === "classic") return "Classic one-time desktop license";
  if (normalizedPlan === "studio") {
    return interval === "monthly" ? "Pro monthly subscription" : "Pro annual subscription";
  }
  return interval === "monthly" ? "Plus monthly subscription" : "Plus annual subscription";
}

function purchaseRenewalText({ plan, interval }) {
  const normalizedPlan = normalizePlanCode(plan) ?? plan;
  if (normalizedPlan === "classic") {
    return "One-time purchase. Classic does not renew automatically.";
  }
  const price = normalizedPlan === "studio"
    ? interval === "monthly" ? "USD $24 each month" : "USD $240 each year"
    : interval === "monthly" ? "USD $12 each month" : "USD $120 each year";
  return `Renews automatically at ${price} until canceled. Cancel anytime; cancellation takes effect at the end of the current billing period.`;
}

async function billingJson(path, body) {
  const action = billingActionForPath(path);
  return billingFetch(path, {
    method: "POST",
    body: JSON.stringify(body),
    ...(action ? { headers: { "X-WireMagic-Action": action } } : {})
  });
}

function billingActionForPath(path) {
  if (path === "/billing/account/login/verify") return "account-login-verify";
  if (path === "/billing/account/logout") return "account-logout";
  return null;
}

async function accountLogoutOutcome(requestLogout) {
  try {
    const result = await requestLogout();
    if (result?.ok === true) {
      return {
        renderSignedOut: true,
        analyticsOutcome: "succeeded",
        message: "Signed out.",
        tone: "neutral"
      };
    }
  } catch (error) {
    if (
      error?.code === "billing_account_logout_local_only" &&
      error?.status === 503
    ) {
      return {
        renderSignedOut: true,
        analyticsOutcome: "local_only",
        message: "This browser is signed out, but the account session may still be active. Contact support if you need it closed.",
        tone: "error"
      };
    }
  }
  return {
    renderSignedOut: false,
    analyticsOutcome: "failed",
    message: "Sign-out could not be confirmed. You may still be signed in; check your connection, then refresh or try again.",
    tone: "error"
  };
}

async function runAccountLogoutInteraction(input) {
  input.setBusy(true);
  try {
    const outcome = await accountLogoutOutcome(input.requestLogout);
    if (outcome.renderSignedOut) {
      input.renderSignedOut();
      input.showLoginMessage(outcome.message, outcome.tone);
    } else {
      input.showSummaryMessage(outcome.message, outcome.tone);
    }
    return outcome;
  } finally {
    input.setBusy(false);
  }
}

function currentBillingLocale() {
  const browserLanguage = Array.isArray(navigator.languages)
    ? navigator.languages.find((language) => typeof language === "string" && language.trim() !== "")
    : "";
  return browserLanguage || navigator.language || document.documentElement.lang || "en";
}

async function billingGet(path) {
  return billingFetch(path, {
    method: "GET"
  });
}

async function billingFetch(path, init) {
  if (!apiBaseUrl) throw billingError("billing_api_not_configured");

  let response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      credentials: "include",
      headers: {
        Accept: "application/json",
        ...(init.method === "POST" ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {})
      }
    });
  } catch {
    throw billingError("billing_network_error");
  }

  const data = await readJsonResponse(response);
  if (!response.ok || data?.ok === false) {
    throw billingError(data?.errorCode ?? `billing_http_${response.status}`, response.status);
  }
  return data;
}

async function readJsonResponse(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function billingError(code, status = 0) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  return error;
}

function billingErrorMessage(error) {
  const code = error?.code ?? "billing_unknown_error";
  switch (code) {
    case "billing_public_purchase_disabled":
      return "Online purchase is not open on this site yet.";
    case "billing_purchase_rate_limited":
    case "billing_account_rate_limited":
      return "Too many attempts. Please wait a moment and try again.";
    case "billing_purchase_invalid_request":
    case "billing_invalid_request":
      return "Check the plan and email details, then try again.";
    case "billing_auth_required":
    case "billing_purchase_session_invalid":
      return "This billing access has expired. Sign in again, start a fresh checkout, or contact support.";
    case "billing_account_session_invalid":
      return "Please sign in again with your purchase email.";
    case "billing_account_login_invalid_code":
      return "The login code is incorrect or expired.";
    case "billing_account_login_not_configured":
      return "Account login is not configured for this site yet.";
    case "billing_account_login_delivery_failed":
      return "The login email could not be sent. Please try again in a moment.";
    case "billing_customer_not_found":
      return "Billing management is not available for this account yet. Please contact support if you already purchased.";
    case "billing_subscription_upgrade_not_configured":
      return "Pro upgrade is not configured for this site yet.";
    case "billing_subscription_upgrade_not_available":
      return "Pro upgrade is only available for active Plus subscriptions.";
    case "billing_subscription_exists":
      return "You already have an active subscription. Cancel it in Manage billing before starting a different one.";
    case "billing_subscription_checkout_in_progress":
      return "A subscription checkout is already open. Finish or close it, then try again.";
    case "billing_classic_license_exists":
      return "This account already owns an active Classic license.";
    case "billing_classic_license_required":
      return "Classic owner add-ons need an active Classic license on this account.";
    case "billing_classic_purchase_pending":
      return "A Classic purchase is already in progress on this account.";
    case "billing_classic_not_configured":
    case "billing_classic_addon_not_configured":
      return "This purchase is not configured for this site yet.";
    case "billing_checkout_rate_limited":
      return "Too many checkouts were started recently. Please wait a moment and try again.";
    case "billing_provider_unavailable":
      return "The payment provider is temporarily unavailable. Please try again in a moment.";
    case "billing_portal_configuration_invalid":
      return "Billing management is temporarily unavailable while account settings are updated.";
    case "billing_account_invalid_request":
      return "Check the email and code, then try again.";
    case "billing_not_configured":
    case "billing_api_not_configured":
      return "Checkout is not configured for this site yet.";
    case "billing_network_error":
      return "The billing service could not be reached. Please check your connection and try again.";
    case "billing_checkout_missing_url":
      return "Checkout was created without a redirect URL. Please contact support.";
    default:
      return "Something went wrong while preparing checkout. Please try again or contact support.";
  }
}

function rememberPurchase(input) {
  writeSessionValue(PURCHASE_INTENT_STORAGE_KEY, input.purchaseIntentId);
  writeSessionValue(PURCHASE_PLAN_STORAGE_KEY, publicPlanSlug(input.plan));
  writeSessionValue(PURCHASE_INTERVAL_STORAGE_KEY, input.interval ?? "");
}

function purchaseHrefFromRememberedSelection(fallback) {
  const plan = readSessionValue(PURCHASE_PLAN_STORAGE_KEY);
  const interval = readSessionValue(PURCHASE_INTERVAL_STORAGE_KEY);
  const params = new URLSearchParams();
  if (plan) params.set("plan", publicPlanSlug(normalizePlanCode(plan) ?? plan));
  if (interval) params.set("interval", interval);
  const query = params.toString();
  return query ? `${fallback}?${query}` : fallback;
}

function writeSessionValue(key, value) {
  try {
    if (typeof value === "string" && value.length > 0) {
      window.sessionStorage.setItem(key, value);
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage failures; the HttpOnly purchase cookie remains authoritative.
  }
}

function readSessionValue(key) {
  try {
    return window.sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function setFormDisabled(form, disabled) {
  form.querySelectorAll("input, button, select, textarea").forEach((element) => {
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLButtonElement ||
      element instanceof HTMLSelectElement ||
      element instanceof HTMLTextAreaElement
    ) {
      element.disabled = disabled;
    }
  });
}

function setButtonBusy(button, busy, label) {
  if (!(button instanceof HTMLButtonElement)) return;
  if (busy) {
    button.dataset.defaultLabel = button.textContent ?? "";
    button.textContent = label;
    button.disabled = true;
    return;
  }

  button.textContent = button.dataset.defaultLabel ?? "Continue to secure checkout";
  button.disabled = false;
}

function showMessage(element, text, tone) {
  if (!(element instanceof HTMLElement)) return;
  element.hidden = false;
  element.textContent = text;
  element.dataset.tone = tone;
}

function setText(root, selector, text) {
  const element = root.querySelector(selector);
  if (element) element.textContent = text;
}
