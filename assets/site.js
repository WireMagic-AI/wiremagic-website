/**
 * @file site — WireMagic public website account, purchase, and navigation runtime
 * @module website/assets
 */

const siteConfig = window.WIREMAGIC_SITE_CONFIG ?? {};
const purchaseEnabled = Boolean(siteConfig.purchaseEnabled);
const googleLoginEnabled = siteConfig.googleLoginEnabled === true;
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
const PURCHASE_KIND_STORAGE_KEY = "wiremagic.purchaseKind";
const PURCHASE_OFFER_STORAGE_KEY = "wiremagic.purchaseOffer";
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
const purchasePricing = window.WireMagicPurchasePricing ?? null;
const PURCHASE_DISCLOSURE_VERSION = purchasePricing?.disclosure;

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
      element.href = siteLanguageHref(appendPurchaseHandoffToken(purchaseHref, readPurchaseHandoffToken()));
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
    ...(selection.billingInterval ? { billingInterval: selection.billingInterval } : {}),
    ...(selection.billingKind ? { billingKind: selection.billingKind } : {}),
    ...(selection.offer ? { offer: selection.offer } : {})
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
    const kind = url.searchParams.get("subscriptionKind");
    const offer = url.searchParams.get("offer");
    return {
      plan,
      billingInterval: ["monthly", "annual"].includes(interval) ? interval : null,
      billingKind: plan !== "classic" && plan !== null
        ? (["standard", "classic_addon"].includes(kind) ? kind : "standard") : null,
      offer: ["standard", "plus_intro", "classic_launch"].includes(offer) ? offer : null
    };
  } catch {
    return { plan: null, billingInterval: null, billingKind: null, offer: null };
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
  if (!page || !purchasePricing) return;
  const localePayload = document.querySelector("#pricing-locale");
  const localeData = localePayload ? JSON.parse(localePayload.textContent) : null;
  const locale = localeData && window.WireMagicPricingLocale
    ? window.WireMagicPricingLocale.create(localeData.locale, localeData.messages) : null;
  const intervalInputs = page.querySelectorAll("input[name='pricingInterval']");
  const handoff = readPurchaseHandoffToken();
  const setLink = (link, selection) => {
    const params = new URLSearchParams({ plan: publicPlanSlug(selection.plan), offer: selection.offer });
    if (selection.interval) params.set("interval", selection.interval);
    if (selection.subscriptionKind === "classic_addon") params.set("subscriptionKind", "classic_addon");
    const href = appendPurchaseHandoffToken(`/purchase/?${params}`, handoff);
    link.dataset.purchaseHref = href;
    if (purchaseEnabled) link.href = siteLanguageHref(href);
  };
  const updatePricing = () => {
    const interval = selectedPricingInterval(page);
    page.setAttribute("data-pricing-interval", interval);
    const introPromotion = page.querySelector("[data-plus-intro-promotion]");
    if (introPromotion) {
      const now = Date.now();
      const available = purchaseEnabled && now < Date.parse(purchasePricing.campaignEndsAt);
      introPromotion.hidden = !available;
      if (available) setLink(introPromotion.querySelector("[data-plus-intro-link]"),
        purchasePricing.makeSelection({ plan: "plus", interval: "monthly", offer: "plus_intro" }, now));
    }
    for (const plan of ["classic", "plus", "studio"]) {
      const selection = purchasePricing.makeSelection({ plan, ...(plan === "classic" ? {} : { interval }) });
      const quote = purchasePricing.describe(selection);
      const copy = locale ? locale.describe(selection, quote, purchasePricing.campaignEndsAt) : quote;
      setText(page, `[data-plan-price='${plan}']`, copy.cardPrice);
      setText(page, `[data-plan-price-unit='${plan}']`, copy.cardUnit);
      setText(page, `[data-plan-billing='${plan}']`, copy.cardBilling);
      page.querySelectorAll(`[data-plan-link='${plan}']`).forEach((link) => {
        setLink(link, selection);
        if (plan === "plus") {
          link.dataset.purchaseLabel = locale ? locale.plusLabel(selection, quote) : selection.offer === "plus_intro" ? "Start Plus for USD $3" : "Subscribe to Plus";
          if (purchaseEnabled) setCtaLabel(link, link.dataset.purchaseLabel);
        }
      });
      if (plan === "classic") { const oldPrice = page.querySelector(".tier-old-price"); if (oldPrice) oldPrice.hidden = selection.offer !== "classic_launch"; }
      const offer = page.querySelector(`[data-plan-offer='${plan}']`);
      if (offer) {
        const offerText = copy.offerSummary || copy.offerCopy;
        offer.textContent = offerText || "";
        offer.hidden = !offerText;
        const offerDetails = page.querySelector(`[data-plan-offer-details='${plan}']`);
        if (offerDetails) offerDetails.hidden = !offerText;
      }
    }
    const standardLink = page.querySelector("[data-plus-standard-link]");
    if (standardLink) {
      standardLink.hidden = interval !== "monthly";
      setLink(standardLink, purchasePricing.makeSelection({ plan: "plus", interval: "monthly", offer: "standard" }));
    }
    const annual = interval === "annual";
    const addonQuote = plan => purchasePricing.describe(purchasePricing.makeSelection({ plan, interval, subscriptionKind: "classic_addon", offer: "standard" }));
    setText(page, "[data-addon-pricing-copy]", locale ? locale.addonCopy(interval, addonQuote("plus"), addonQuote("studio")) : annual
      ? "Plus Add-on: USD $60/year (USD $5/month equivalent). Pro Add-on: USD $140/year (about USD $11.67/month equivalent)."
      : "Plus Add-on: USD $6/month. Pro Add-on: USD $14/month.");
    page.querySelectorAll("[data-addon-plan]").forEach((link) => setLink(link,
      purchasePricing.makeSelection({ plan: link.dataset.addonPlan, interval, subscriptionKind: "classic_addon", offer: "standard" })));
  };
  intervalInputs.forEach((input) => {
    input.addEventListener("change", () => {
      updatePricing();
      analytics.track("website.pricing_interval_changed", { billingInterval: selectedPricingInterval(page) });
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
  const message = page.querySelector("[data-purchase-message]");
  const editor = page.querySelector("[data-purchase-editor]");
  const notice = page.querySelector("[data-purchase-disabled]");
  if (!(form instanceof HTMLFormElement)) return;
  if (!purchaseEnabled || !purchasePricing || !window.WireMagicPurchaseFlow) {
    setFormDisabled(form, true);
    if (notice) notice.hidden = false;
    setText(page, "[data-flow-title]", commerceText("Checkout is temporarily unavailable"));
    setText(page, "[data-flow-copy]", commerceText("Please try again later or contact support. No payment will be collected on this page."));
    showMessage(message, commerceText("Online purchases are temporarily unavailable. No payment will be collected."), "neutral");
    return;
  }
  if (notice) notice.hidden = true;
  let selection = null;
  let selectionError = null;
  let freshTerminalEntryHandled = false;
  let lastTrackedQuote = null;
  let accountPurchaseIdentity = null;
  const identityMethod = () => accountPurchaseIdentity ? "account_session" : "email_entry";
  try { selection = purchasePricing.fromSearch(window.location.search); }
  catch (error) { selectionError = error; }
  const entrySurface = purchaseEntrySurface();
  const trackVisibleQuote = () => {
    if (!selection) return;
    const key = `${selection.plan}:${selection.interval}:${selection.subscriptionKind}:${selection.offer}`;
    if (key === lastTrackedQuote) return;
    lastTrackedQuote = key;
    analytics.track("website.purchase_quote_viewed", {
      purchaseEntrySurface: entrySurface,
      identityMethod: identityMethod(),
      ...purchasePlanAnalyticsProperties(selection)
    });
  };
  const clearConsents = () => {
    for (const name of ["terms", "digitalDelivery"]) form.elements.namedItem(name).checked = false;
  };
  const showPurchaseIdentity = () => {
    const emailFields = page.querySelector("[data-purchase-email-fields]");
    const accountLine = page.querySelector("[data-purchase-account-email]");
    if (emailFields) emailFields.hidden = Boolean(accountPurchaseIdentity);
    if (accountLine) accountLine.hidden = !accountPurchaseIdentity;
    const googleLink = page.querySelector("[data-purchase-google-login]");
    if (typeof HTMLAnchorElement !== "undefined" && googleLink instanceof HTMLAnchorElement) {
      googleLink.hidden = !googleLoginEnabled || Boolean(accountPurchaseIdentity);
      if (googleLoginEnabled) googleLink.href = googleLoginStartUrl(`${window.location.pathname}${window.location.search}`);
    }
    setText(page, "[data-purchase-account-address]", accountPurchaseIdentity?.email ?? "");
    if (accountPurchaseIdentity) {
      form.elements.namedItem("email").value = accountPurchaseIdentity.email;
      form.elements.namedItem("emailConfirmation").value = accountPurchaseIdentity.email;
    }
  };
  const updateChoice = () => {
    if (!selection) return;
    page.dataset.selectedPlan = selection.plan;
    form.querySelector("input[name='plan']").value = selection.plan;
    for (const input of form.querySelectorAll("input[name='interval']")) {
      input.checked = input.value === selection.interval;
    }
    for (const input of form.querySelectorAll("input[name='offer']")) {
      input.checked = input.value === selection.offer;
    }
    for (const item of page.querySelectorAll("[data-subscription-only]")) item.hidden = selection.plan === "classic";
    const options = page.querySelector("[data-offer-options]");
    if (options) options.hidden = !(selection.plan === "plus" && selection.interval === "monthly" && selection.subscriptionKind === "standard");
    const intro = page.querySelector("[data-intro-option]");
    if (intro) intro.hidden = Date.now() >= Date.parse(purchasePricing.campaignEndsAt);
    updateSelectedPlanPanel(page, selection);
  };
  const controller = createWebsitePurchaseFlow((state) => {
    if (state.canSubmit && state.current?.kind === "terminal" && !freshTerminalEntryHandled) {
      freshTerminalEntryHandled = true;
      if (!accountPurchaseIdentity) {
        for (const name of ["email", "emailConfirmation"]) form.elements.namedItem(name).value = "";
      }
      clearConsents();
    }
    const canEdit = state.canSubmit && Boolean(selection);
    editor.hidden = !canEdit;
    setFormDisabled(form, !canEdit);
    if (canEdit) {
      for (const input of form.querySelectorAll("input[name='interval']")) input.disabled = selection.plan === "classic";
      showMessage(message, state.error ? billingErrorMessage(state.error) : "", state.error ? "error" : "neutral");
    }
    renderPurchaseFlowPanel(page, state, selectionError);
    updateChoice();
    if (canEdit) trackVisibleQuote();
  }, selection && !selectionError ? "new_purchase" : "status",
  () => accountPurchaseIdentity,
  (error) => {
    if (["billing_purchase_account_changed", "billing_account_session_invalid", "billing_auth_required"].includes(error?.code)) {
      clearConsents();
      accountPurchaseIdentity = null;
      showPurchaseIdentity();
    }
  }, identityMethod);
  wirePurchaseFlowActions(page, controller, () => {
    const error = controller.getState().error;
    if (selection && ["billing_intro_offer_not_eligible", "billing_offer_expired"].includes(error?.code)) {
      selection = purchasePricing.makeSelection({ ...selection, offer: "standard" });
    }
    clearConsents();
    updateChoice();
  });
  form.querySelectorAll("input[name='interval'], input[name='offer']").forEach((input) => {
    input.addEventListener("change", () => {
      if (!controller.getState().canSubmit || !selection) return;
      clearConsents();
      try {
        selection = purchasePricing.makeSelection({
          plan: selection.plan,
          interval: selection.plan === "classic" ? null : selectedRadioValue(form, "interval"),
          subscriptionKind: selection.subscriptionKind,
          ...(input.name === "offer" ? { offer: input.value } : {})
        });
        selectionError = null;
        updateChoice();
        trackVisibleQuote();
      } catch (error) { selectionError = error; renderPurchaseFlowPanel(page, controller.getState(), error); }
    });
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!controller.getState().canSubmit || !selection || selectionError) return;
    analytics.track("website.purchase_submit_clicked", { ...purchasePlanAnalyticsProperties(selection), identityMethod: identityMethod() });
    const payload = purchasePayload(form);
    if (payload.kind === "error") {
      trackPurchaseFlowFailure("form_validation", selection, null, identityMethod());
      showMessage(message, payload.message, "error");
      return;
    }
    const { plan: _plan, interval: _interval, ...confirmedFields } = payload.value;
    await controller.submit({ selection, ...confirmedFields });
  });
  const handoff = readPurchaseHandoffToken();
  if (handoff) form.dataset.handoffToken = handoff;
  updateChoice();
  void (async () => {
    try {
      const result = await billingGet("/billing/account/me");
      if (result?.account?.id && isPlausibleEmail(result.account.email)) {
        accountPurchaseIdentity = { id: result.account.id, email: result.account.email };
      }
    } catch (error) {
      if (error?.status !== 401) {
        showMessage(message, commerceText("We couldn’t check your account. You can still enter your email to purchase."), "neutral");
      }
    }
    showPurchaseIdentity();
    await controller.bootstrap();
  })();
}

function createWebsitePurchaseFlow(onState, entryMode = "status", getAccountIdentity = () => null, onIdentityFailure = () => {}, identityMethod = () => null) {
  return window.WireMagicPurchaseFlow.createController({
    pricing: purchasePricing,
    entryMode,
    requestCurrent: async () => {
      if (!getAccountIdentity()) return billingGet("/billing/purchase/current/status");
      try {
        return await billingFetch("/billing/purchase/current/status", {
          method: "GET", cache: "no-store",
          headers: { "X-WireMagic-Purchase-Mode": "account" }
        });
      } catch (error) {
        onIdentityFailure(error);
        throw error;
      }
    },
    requestStart: (payload) => {
      const identity = getAccountIdentity();
      if (!identity) return billingJson("/billing/purchase/start", payload);
      const { email: _email, emailConfirmation: _confirmation, ...confirmed } = payload;
      return billingFetch("/billing/purchase/start", {
        method: "POST",
        headers: { "X-WireMagic-Purchase-Mode": "account", "X-WireMagic-Action": "purchase-account-start" },
        body: JSON.stringify({ ...confirmed, useAccountEmail: true, expectedAccountId: identity.id, expectedEmail: identity.email })
      });
    },
    requestCheckout: (payload) => {
      if (!getAccountIdentity()) return billingJson("/billing/checkout/session", payload);
      return billingFetch("/billing/checkout/session", {
        method: "POST",
        headers: { "X-WireMagic-Purchase-Mode": "account", "X-WireMagic-Action": "purchase-account-checkout" },
        body: JSON.stringify(payload)
      });
    },
    requestAbandon: () => getAccountIdentity() ? billingFetch("/billing/checkout/abandon", {
      method: "POST",
      headers: {
        "X-WireMagic-Action": "checkout-abandon",
        "X-WireMagic-Purchase-Mode": "account"
      },
      body: "{}"
    }) : billingJson("/billing/checkout/abandon", {}),
    onAbandoned: (selection) => {
      analytics.track("website.purchase_plan_change_completed", { ...purchasePlanAnalyticsProperties(selection), ...(identityMethod() ? { identityMethod: identityMethod() } : {}) });
      analytics.flush();
      rememberPurchase({ purchaseIntentId: "", plan: "", interval: "" });
      window.location.assign(siteLanguageHref("/pricing/"));
    },
    onState: (state) => {
      if (state.phase !== "new" && state.current?.selection) rememberPurchase({ purchaseIntentId: state.current.purchaseIntentId, ...state.current.selection });
      onState(state);
    },
    onAccepted: (snapshot, purchaseIntentId) => {
      rememberPurchase({ purchaseIntentId, ...snapshot.selection });
      analytics.track("website.purchase_form_accepted", { ...purchasePlanAnalyticsProperties(snapshot.selection), ...(identityMethod() ? { identityMethod: identityMethod() } : {}) });
    },
    onRedirect: (url, snapshot) => {
      analytics.track("website.checkout_redirected", { ...purchasePlanAnalyticsProperties(snapshot.selection), ...(identityMethod() ? { identityMethod: identityMethod() } : {}) });
      analytics.flush();
      window.location.assign(url);
    },
    onFailure: (stage, snapshot, error) => {
      onIdentityFailure(error);
      if (["form_validation", "purchase_start", "checkout_session", "checkout_abandon"].includes(stage)) {
        trackPurchaseFlowFailure(stage, snapshot?.selection ?? {}, error, identityMethod());
      }
    }
  });
}

function renderPurchaseFlowPanel(page, state, selectionError = null) {
  const panel = page.querySelector("[data-purchase-flow-panel]");
  if (!panel) return;
  const isCancelPage = page.hasAttribute("data-billing-cancel-page");
  panel.hidden = !isCancelPage && state.canSubmit && !selectionError;
  const current = state.current;
  let title = commerceText("Checking your purchase");
  let copy = commerceText("We’re checking this browser for an existing checkout before starting another.");
  if (isCancelPage && state.canSubmit) {
    title = commerceText("Review your next step");
    copy = commerceText("This browser has no active payment to resume. Check your receipt or original payment page before starting a new purchase.");
  }
  if (selectionError && !state.current?.selection) { title = commerceText("Review your plan"); copy = commerceText("This purchase link is invalid or the offer has ended. Choose a current plan to continue."); }
  else if (state.phase === "ready") {
    title = commerceText("We couldn’t prepare checkout");
    copy = commerceText("Please try again to open the secure payment page for your confirmed plan.");
  } else if (state.phase === "recoverable") {
    title = commerceText("Continue your checkout");
    copy = state.error?.code?.startsWith("billing_checkout_change_")
      ? commerceText("We couldn’t confirm that the original checkout ended. Check again or continue it before changing plans.")
      : commerceText("A purchase is already in progress in this browser. Continue it or end this unpaid checkout to choose another plan.");
  } else if (state.phase === "processing") {
    title = current?.status === "email_pending" ? commerceText("This purchase needs attention") : commerceText("Your payment is being confirmed");
    copy = current?.status === "email_pending"
      ? commerceText("Return to the original purchase page or contact support to finish confirming this purchase. We won’t start another payment here.")
      : commerceText("Check the original payment page or check the status again here. We won’t start another payment.");
  } else if (state.phase === "terminal") {
    const presentation = statusPresentation(current?.status);
    title = presentation.title;
    copy = presentation.copy;
  } else if (state.phase === "reconfirm") {
    title = commerceText("Please review the price again");
    copy = billingErrorMessage(state.error);
  } else if (state.phase === "blocked") {
    title = commerceText("We can’t confirm the purchase status yet");
    copy = billingErrorMessage(state.error) + " " + commerceText("Check your original payment page before trying again.");
  } else if (["starting", "opening", "redirecting"].includes(state.phase)) {
    title = commerceText("Preparing secure checkout");
    copy = commerceText("Please keep this page open while we confirm the selected plan.");
  } else if (state.phase === "changing") {
    title = commerceText("Ending your unpaid checkout");
    copy = commerceText("We’re checking with Stripe before you choose another plan.");
  }
  if (["ready", "recoverable", "reconfirm", "blocked"].includes(state.phase) &&
      ["billing_public_purchase_disabled", "billing_checkout_paused"].includes(state.error?.code)) {
    title = commerceText("Checkout is temporarily unavailable");
    copy = billingErrorMessage(state.error);
  }
  setText(panel, "[data-flow-title]", title);
  setText(panel, "[data-flow-copy]", copy);
  const details = panel.querySelector("[data-flow-order]");
  const selected = current?.selection ?? state.snapshot?.selection;
  details.hidden = !selected;
  if (selected) {
    const quote = commerceQuote(purchasePricing.describe(selected, current?.pricing ?? null));
    setText(details, "[data-flow-plan]", `${quote.name} · ${quote.price}`);
    setText(details, "[data-flow-billing]", `${quote.billing} ${quote.renewal}`);
    setText(details, "[data-flow-expiry]", current?.pricing?.expiresAt
      ? commerceText("Checkout available until {date} (your local time). Resuming does not extend this time.", { date: new Date(current.pricing.expiresAt).toLocaleString(globalThis.WireMagicSiteLanguage?.locale) }) : "");
  }
  for (const [name, allowed] of [["resume", state.canResume], ["retry", state.canRetry], ["review", state.canReconfirm], ["change-plan", state.canChangePlan]]) {
    const button = panel.querySelector(`[data-flow-${name}]`);
    button.hidden = !allowed || (Boolean(selectionError) && !state.current?.selection);
    button.disabled = !allowed;
  }
  setText(panel, "[data-flow-resume]", state.phase === "ready"
    ? commerceText("Try checkout again") : commerceText("Continue original checkout"));
  setText(panel, "[data-flow-review]", state.error?.code === "billing_intro_offer_not_eligible"
    ? commerceText("Review Plus at USD $9/month") : state.error?.code === "billing_price_confirmation_required" ? commerceText("Reload current prices") : commerceText("Review a new purchase"));
}

function wirePurchaseFlowActions(page, controller, beforeReconfirm = () => {}) {
  page.querySelector("[data-flow-resume]")?.addEventListener("click", () => void controller.resume());
  page.querySelector("[data-flow-retry]")?.addEventListener("click", () => void controller.retry());
  page.querySelector("[data-flow-change-plan]")?.addEventListener("click", () => void controller.changePlan());
  page.querySelector("[data-flow-review]")?.addEventListener("click", () => {
    if (controller.getState().error?.code === "billing_price_confirmation_required") { window.location.reload(); return; }
    beforeReconfirm();
    controller.reconfirm();
  });
}

function trackPurchaseFlowFailure(failureStage, selection, error, identityMethod = null) {
  analytics.track("website.purchase_flow_failed", {
    failureStage,
    failureCategory:
      failureStage === "form_validation"
        ? "validation"
        : analyticsFailureCategory(error),
    ...purchasePlanAnalyticsProperties(selection),
    ...(identityMethod ? { identityMethod } : {})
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
      title: commerceText("We cannot confirm this purchase in this browser"),
      copy:
        commerceText("The payment may still be complete, but this page is missing the purchase details needed for an automatic status check. Check your Stripe receipt email or contact support.")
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
        commerceText("If WireMagic does not open, launch the desktop app and sign in with your purchase email.");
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
      analytics.reportInstallerDownloadConversion();
    });
  });
}

async function initDownloadRecommendation() {
  if (!document.querySelector("[data-download-card]")) return;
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
  const isWindows = platform.includes("win");
  if (!isWindows && !platform.includes("mac")) return null;

  let architecture = userAgentData?.architecture;
  let bitness = userAgentData?.bitness;
  if ((!architecture || (isWindows && !bitness)) && typeof userAgentData?.getHighEntropyValues === "function") {
    try {
      const hints = await userAgentData.getHighEntropyValues(
        isWindows ? ["architecture", "bitness"] : ["architecture"]
      );
      architecture ??= hints?.architecture;
      bitness ??= hints?.bitness;
    } catch {
      // Missing client hints must not turn a platform name into a CPU guess.
    }
  }
  const normalizedArchitecture = String(architecture ?? "").toLowerCase();
  if (isWindows) {
    const unknownWindows = { platform: "windows", architecture: null };
    const userAgent = String(navigatorLike?.userAgent ?? "").toLowerCase();
    if (String(bitness) === "32" || /arm|aarch/.test(normalizedArchitecture) || /arm64|aarch64/.test(userAgent)) {
      return unknownWindows;
    }
    if (["x64", "x86_64", "amd64"].includes(normalizedArchitecture) ||
        (normalizedArchitecture === "x86" && String(bitness) === "64")) {
      return { platform: "windows", architecture: "x64" };
    }
    if (/\bwin64\b|\bwow64\b|\bx64\b/.test(userAgent)) {
      return { platform: "windows", architecture: "x64" };
    }
    return unknownWindows;
  }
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
  if (!purchasePricing || !window.WireMagicPurchaseFlow) {
    setText(page, "[data-flow-title]", commerceText("Purchase status is unavailable"));
    setText(page, "[data-flow-copy]", commerceText("Reload this page, return to the original payment page, or contact support. We cannot confirm whether payment completed."));
    return;
  }
  const controller = createWebsitePurchaseFlow((state) => {
    renderPurchaseFlowPanel(page, state);
    const link = page.querySelector("[data-purchase-retry-link]");
    if (link) link.hidden = !state.canSubmit && !state.canReconfirm;
  });
  wirePurchaseFlowActions(page, controller);
  page.querySelector("[data-purchase-retry-link]")?.addEventListener("click", recordBillingCancelRetryAnalytics);
  void controller.bootstrap();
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
  const googleLoginLink = page.querySelector("[data-google-login]");
  const googleLoginMessage = page.querySelector("[data-google-login-message]");
  const googleBindPanel = page.querySelector("[data-google-bind-panel]");
  const googleBindButton = page.querySelector("[data-google-bind]");
  const googleCancelButton = page.querySelector("[data-google-cancel]");
  const googleBindMessage = page.querySelector("[data-google-bind-message]");
  const googleResult = new URLSearchParams(window.location.search).get("google");
  let pendingGoogleEmail = "";
  let freshlyVerifiedEmail = "";
  const revealGoogleBindForVerifiedEmail = () => {
    if (googleBindPanel) {
      googleBindPanel.hidden = !pendingGoogleEmail ||
        freshlyVerifiedEmail.toLowerCase() !== pendingGoogleEmail.toLowerCase();
    }
  };
  if (typeof HTMLAnchorElement !== "undefined" && googleLoginLink instanceof HTMLAnchorElement) {
    googleLoginLink.hidden = !googleLoginEnabled;
    if (googleLoginEnabled) googleLoginLink.href = googleLoginStartUrl(siteLanguageHref("/account/"));
  }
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
    if (googleBindPanel) googleBindPanel.hidden = true;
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
  if (googleLoginEnabled && googleResult === "pending") {
    void billingGet("/billing/account/google/pending").then((result) => {
      if (!isPlausibleEmail(result?.email)) throw billingError("billing_google_pending_missing");
      pendingGoogleEmail = result.email;
      revealGoogleBindForVerifiedEmail();
      const emailInput = loginForm?.elements.namedItem("email");
      if (emailInput instanceof HTMLInputElement) emailInput.value = pendingGoogleEmail;
      showMessage(googleLoginMessage, commerceText("Verify this email once to connect your Google account. Then future Google sign-ins will be quicker."), "neutral");
    }).catch(() => {
      showMessage(googleLoginMessage, commerceText("The Google connection expired. Start again with Google or use email sign-in."), "error");
    });
  } else {
    if (googleResult) showMessage(googleLoginMessage, commerceText("Google sign-in could not be completed. Please try again or use your email code."), "error");
    loadAccountSummary(renderSignedIn).catch((error) => {
      if (shouldResetAnalyticsIdentityForAccountError(error)) analytics.resetAccount();
      renderSignedOut();
    });
  }

  if (loginForm instanceof HTMLFormElement) {
    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = inputValue(loginForm, "email").trim();
      if (!isPlausibleEmail(email)) {
        showMessage(loginMessage, commerceText("Enter the email used for purchase."), "error");
        return;
      }
      const submitButton = loginForm.querySelector("[data-account-login-submit]");
      setButtonBusy(submitButton, true, commerceText("Sending code..."));
      showMessage(loginMessage, commerceText("Sending a login code..."), "neutral");
      try {
        const result = await billingJson("/billing/account/login/request", {
          email,
          locale: currentBillingLocale()
        });
        pendingEmail = email;
        renderAccountCodeStep(page, email);
        showMessage(codeMessage, commerceText("Enter the code sent to your purchase email."), "neutral");
        const codeInput = codeForm?.querySelector("input[name='code']");
        if (codeInput instanceof HTMLInputElement && typeof result.debugCode === "string") {
          codeInput.value = result.debugCode;
          showMessage(codeMessage, commerceText("Test code filled for this environment."), "neutral");
        }
        trackAccountAction("login_code_request", "succeeded");
      } catch (error) {
        trackAccountAction("login_code_request", "failed", { error });
        showMessage(loginMessage, billingErrorMessage(error), "error");
      } finally {
        setButtonBusy(submitButton, false, commerceText("Send login code"));
      }
    });
  }

  if (codeForm instanceof HTMLFormElement) {
    codeForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const code = inputValue(codeForm, "code").trim();
      const email = pendingEmail || inputValue(codeForm, "email").trim();
      if (!isPlausibleEmail(email) || !/^[0-9]{6}$/u.test(code)) {
        showMessage(codeMessage, commerceText("Enter the 6-digit code from your email."), "error");
        return;
      }
      const submitButton = codeForm.querySelector("[data-account-code-submit]");
      setButtonBusy(submitButton, true, commerceText("Signing in..."));
      try {
        const result = await billingJson("/billing/account/login/verify", { email, code });
        recordLoginVerifyAnalytics(result);
        await renderSignedIn(result, false);
        freshlyVerifiedEmail = email;
        revealGoogleBindForVerifiedEmail();
      } catch (error) {
        trackAccountAction("login_verify", "failed", { error });
        showMessage(codeMessage, billingErrorMessage(error), "error");
      } finally {
        setButtonBusy(submitButton, false, commerceText("Sign in"));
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
      setButtonBusy(portalButton, true, commerceText("Opening billing..."));
      showMessage(summaryMessage, commerceText("Opening secure billing management..."), "neutral");
      try {
        const result = await billingJson("/billing/portal/session", {});
        if (typeof result.url !== "string") throw billingError("billing_checkout_missing_url");
        trackAccountAction("billing_portal", "succeeded");
        analytics.flush();
        window.location.href = result.url;
      } catch (error) {
        trackAccountAction("billing_portal", "failed", { error });
        showMessage(summaryMessage, billingErrorMessage(error), "error");
        setButtonBusy(portalButton, false, commerceText("Manage billing"));
      }
    });
  }

  if (upgradeButton instanceof HTMLButtonElement) {
    upgradeButton.addEventListener("click", async () => {
      setButtonBusy(upgradeButton, true, commerceText("Opening upgrade..."));
      showMessage(summaryMessage, commerceText("Opening secure Pro upgrade..."), "neutral");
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
        setButtonBusy(upgradeButton, false, commerceText("Upgrade to Pro"));
      }
    });
  }

  if (summaryPanel instanceof HTMLElement && page.dataset.accountState !== "signed-in") {
    summaryPanel.hidden = true;
  }
  if (googleBindButton instanceof HTMLButtonElement) {
    googleBindButton.addEventListener("click", async () => {
      googleBindButton.disabled = true;
      try {
        const result = await billingJson("/billing/account/google/bind", {});
        const target = new URL(result.returnUrl);
        if (target.origin !== window.location.origin || !["/account/", "/purchase/"].includes(target.pathname)) {
          throw billingError("billing_google_invalid_return");
        }
        window.location.assign(target.toString());
      } catch (error) {
        showMessage(googleBindMessage, billingErrorMessage(error), "error");
      } finally {
        googleBindButton.disabled = false;
      }
    });
  }
  if (googleCancelButton instanceof HTMLButtonElement) {
    googleCancelButton.addEventListener("click", async () => {
      try { await billingJson("/billing/account/google/cancel", {}); } catch { /* Cookie expires shortly. */ }
      window.location.assign(siteLanguageHref("/account/"));
    });
  }
}

function googleLoginStartUrl(returnPath) {
  // The OAuth return-path contract predates website language preferences.
  // Keep its query allowlist unchanged; the site restores the saved language on return.
  const target = new URL(returnPath, "https://wiremagic.ai");
  target.searchParams.delete("lang");
  return `${apiBaseUrl}/billing/account/google/start?return=${encodeURIComponent(target.pathname + target.search)}`;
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
    upgradeButton.textContent = commerceText("Upgrade to Pro");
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
      return commerceText("Trial");
    default:
      return "Free";
  }
}

function accountStatusLabel(entitlement) {
  switch (entitlement?.status) {
    case "active":
      return commerceText("Active");
    case "past_due":
      return commerceText("Payment needs attention");
    case "grace":
      return commerceText("Grace period");
    case "revoked":
      return commerceText("Revoked");
    default:
      return commerceText("Inactive");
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
    return commerceText("Update your payment method in Manage billing to keep paid access.");
  }
  if (entitlement.status === "grace") {
    const until = formatAccountDate(entitlement.offlineGraceUntil);
    return until
      ? commerceText("Paid access continues until {date} while the payment is retried.", { date: until })
      : commerceText("Paid access continues for a short grace period while the payment is retried.");
  }
  if (entitlement.status === "revoked") {
    // A Classic license is a one-time purchase, so it can only reach this state
    // through a refund or a manual revocation — never through expiry.
    return entitlement.plan === "classic"
      ? commerceText("This Classic license was revoked. Contact support if that looks wrong.")
      : commerceText("Paid access has ended. Start a new subscription to restore it.");
  }
  if (entitlement.plan === "classic") {
    return commerceText("Lifetime desktop license, including all future version updates. AI credits come from Plus or Pro.");
  }
  if (isClassicAddonEntitlement(entitlement)) {
    return commerceText("{plan} add-on on your Classic license.", { plan: accountPlanLabel(entitlement) });
  }
  const trialEnds = formatAccountDate(entitlement.trialExpiresAt);
  if (entitlement.plan === "trial" && trialEnds) return commerceText("Trial ends {date}.", { date: trialEnds });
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
  const refill = resetsOn ? commerceText(" · refills {date}", { date: resetsOn }) : "";
  if (standard === 0 && advanced === 0) return commerceText("All credits used{refill}", { refill });
  // "standard" only means something next to an advanced balance, and 1.0 grants
  // none, so the qualifier appears only when there is something to contrast.
  if (advanced > 0) return commerceText("{standard} standard · {advanced} advanced{refill}", { standard, advanced, refill });
  return commerceText("{count} credits{refill}", { count: standard, refill });
}

// A paid plan whose billing is interrupted still has AI in the plan, so it must
// not read the same as a plan that never included it. Classic is the exception:
// it never carried AI credits, so its billing state is irrelevant here.
function accountQuotaAbsenceLabel(entitlement) {
  if (entitlement?.plan === "classic") return commerceText("Not included on this plan");
  switch (entitlement?.status) {
    case "past_due":
    case "grace":
      return commerceText("Paused until the payment is resolved");
    case "revoked":
      return commerceText("Ended with the subscription");
    default:
      return commerceText("Not included on this plan");
  }
}

function formatAccountDate(value) {
  if (typeof value !== "string") return "";
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  return new Intl.DateTimeFormat(globalThis.WireMagicSiteLanguage?.locale, { dateStyle: "medium" }).format(
    new Date(timestamp)
  );
}

function confirmAccountDeviceRelease(device) {
  const name = device.deviceName || commerceText("{platform} device", { platform: accountDevicePlatformLabel(device.platform) });
  return window.confirm(
    commerceText("Remove paid access from {name}? ", { name }) +
      commerceText("The server releases its Professional device slot and revokes its attached sessions immediately. ") +
      commerceText("If that computer is offline, its current local paid lease may remain until it reconnects or the lease expires. ") +
      commerceText("Project files on the computer are not deleted.")
  );
}

function accountDevicePlatformLabel(platform) {
  if (platform === "mac") return "macOS";
  if (platform === "windows") return "Windows";
  return "Linux";
}

function formatAccountDeviceLastSeen(value) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return commerceText("recently");
  return new Intl.DateTimeFormat(globalThis.WireMagicSiteLanguage?.locale, {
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

// A Classic owner's add-on projects the requested desktop major as a number,
// while a standard subscription tracks "current". The account response uses
// this distinction to identify add-ons; it is not an upgrade restriction.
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
        title: commerceText("Purchase status is temporarily unavailable"),
        copy: billingErrorMessage(error)
      });
      return;
    }

    if (attempts >= maxAttempts) {
      renderPurchaseStatus(page, {
        status: "processing",
        title: commerceText("Still processing"),
        copy:
          commerceText("WireMagic is still confirming the payment. Keep your receipt email and refresh this page in a few minutes.")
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
        title: commerceText("Your purchase is active"),
        copy:
          commerceText("Use the Account page or open WireMagic and sign in with the same email used at checkout. Your plan access updates automatically.")
      };
    case "ready_for_checkout":
      return {
        status,
        title: commerceText("Checkout was not completed"),
        copy: commerceText("Your purchase email is saved for this checkout attempt. Return to the purchase page when you are ready.")
      };
    case "checkout_created":
      return {
        status,
        title: commerceText("Waiting for checkout completion"),
        copy: commerceText("If you already paid, WireMagic is waiting for Stripe to confirm the payment.")
      };
    case "processing":
      return {
        status,
        title: commerceText("Finishing activation"),
        copy: commerceText("Payment can take a short moment to appear in WireMagic while it is confirmed.")
      };
    case "failed":
      return {
        status,
        title: commerceText("Payment did not complete"),
        copy: commerceText("No paid access was activated. You can try checkout again or contact support.")
      };
    case "expired":
      return {
        status,
        title: commerceText("This checkout expired"),
        copy: commerceText("Start a fresh purchase when you are ready.")
      };
    case "canceled":
      return {
        status,
        title: commerceText("Checkout was canceled"),
        copy: commerceText("This checkout is no longer active. Check your payment receipt before starting another purchase.")
      };
    case "refunded":
      return {
        status,
        title: commerceText("This purchase was refunded"),
        copy: commerceText("Paid access from this purchase is no longer active.")
      };
    default:
      return {
        status: "unknown",
        title: commerceText("Purchase status is unavailable"),
        copy: commerceText("Please check your receipt email or contact support.")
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
      return commerceText("Active");
    case "processing":
    case "checkout_created":
      return commerceText("Processing");
    case "ready_for_checkout":
      return commerceText("Checkout open");
    case "failed":
    case "expired":
    case "canceled":
    case "refunded":
      return commerceText("Needs attention");
    default:
      return commerceText("Status unknown");
  }
}

function isTerminalPurchaseStatus(status) {
  return ["active", "failed", "expired", "canceled", "refunded"].includes(status);
}

function rememberedPurchaseAnalyticsProperties() {
  return purchasePlanAnalyticsProperties({
    plan: normalizePlanCode(readSessionValue(PURCHASE_PLAN_STORAGE_KEY)),
    interval: readSessionValue(PURCHASE_INTERVAL_STORAGE_KEY),
    billingKind: readSessionValue(PURCHASE_KIND_STORAGE_KEY),
    offer: readSessionValue(PURCHASE_OFFER_STORAGE_KEY)
  });
}

function purchasePlanAnalyticsProperties(input) {
  const plan = normalizePlanCode(input.plan) ?? input.plan;
  return {
    ...(["classic", "plus", "studio"].includes(plan) ? { plan } : {}),
    ...(plan !== "classic" && ["monthly", "annual"].includes(input.interval)
      ? { billingInterval: input.interval }
      : {}),
    ...(plan !== "classic" && ["standard", "classic_addon"].includes(input.subscriptionKind ?? input.billingKind)
      ? { billingKind: input.subscriptionKind ?? input.billingKind } : {}),
    ...(["standard", "plus_intro", "classic_launch"].includes(input.offer)
      ? { offer: input.offer } : {})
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
    return { kind: "error", message: commerceText("Choose a valid plan.") };
  }
  if (plan !== "classic" && !["monthly", "annual"].includes(interval)) {
    return { kind: "error", message: commerceText("Choose monthly or annual billing.") };
  }
  if (!email || !emailConfirmation) {
    return { kind: "error", message: commerceText("Enter your email address twice.") };
  }
  if (!isPlausibleEmail(email) || !isPlausibleEmail(emailConfirmation)) {
    return { kind: "error", message: commerceText("Enter a valid email address.") };
  }
  if (email.toLowerCase() !== emailConfirmation.toLowerCase()) {
    return { kind: "error", message: commerceText("The two email addresses do not match.") };
  }
  if (!(terms instanceof HTMLInputElement) || !terms.checked) {
    return { kind: "error", message: commerceText("Accept the terms before continuing.") };
  }
  if (!(digitalDelivery instanceof HTMLInputElement) || !digitalDelivery.checked) {
    return {
      kind: "error",
      message: commerceText("Acknowledge immediate digital delivery before continuing.")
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

function updateSelectedPlanPanel(page, selection) {
  const copy = commerceQuote(purchasePricing.describe(selection));
  setText(page, "[data-selected-plan-name]", copy.name);
  setText(page, "[data-selected-plan-tagline]", copy.tagline);
  setText(page, "[data-selected-plan-price]", copy.price);
  setText(page, "[data-selected-plan-billing]", copy.billing);
  setText(page, "[data-purchase-summary]", selection.plan === "classic"
    ? commerceText("Classic one-time desktop license") : commerceText(`${purchasePricing.describe(selection).name} ${selection.interval} subscription`));
  setText(page, "[data-purchase-renewal]", copy.renewal);
  const note = page.querySelector("[data-purchase-offer-note]");
  if (note) {
    note.textContent = copy.offerCopy || "";
    const details = page.querySelector("[data-purchase-offer-details]");
    if (details) {
      details.hidden = !copy.offerCopy;
      setText(details, "summary", selection.subscriptionKind === "classic_addon"
        ? commerceText("Requires an active Classic license") : commerceText("Offer eligibility and dates"));
    }
  }
  const points = page.querySelector("[data-selected-plan-points]");
  if (points) points.replaceChildren(...copy.points.map((point) => {
    const item = document.createElement("li"); item.textContent = point; return item;
  }));
}

function purchaseSummaryText({ plan, interval }) {
  const normalizedPlan = normalizePlanCode(plan) ?? plan;
  if (normalizedPlan === "classic") return commerceText("Classic one-time desktop license");
  if (normalizedPlan === "studio") {
    return interval === "monthly" ? commerceText("Pro monthly subscription") : commerceText("Pro annual subscription");
  }
  return interval === "monthly" ? commerceText("Plus monthly subscription") : commerceText("Plus annual subscription");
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
  if (path === "/billing/account/google/bind") return "google-link-bind";
  if (path === "/billing/account/google/cancel") return "google-link-cancel";
  if (path === "/billing/checkout/abandon") return "checkout-abandon";
  return null;
}

async function accountLogoutOutcome(requestLogout) {
  try {
    const result = await requestLogout();
    if (result?.ok === true) {
      return {
        renderSignedOut: true,
        analyticsOutcome: "succeeded",
        message: commerceText("Signed out."),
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
        message: commerceText("This browser is signed out, but the account session may still be active. Contact support if you need it closed."),
        tone: "error"
      };
    }
  }
  return {
    renderSignedOut: false,
    analyticsOutcome: "failed",
    message: commerceText("Sign-out could not be confirmed. You may still be signed in; check your connection, then refresh or try again."),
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
    method: "GET",
    cache: "no-store"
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
    case "billing_checkout_paused":
      return commerceText("Online purchases are temporarily unavailable. Please try again shortly.");
    case "billing_purchase_rate_limited":
    case "billing_account_rate_limited":
      return commerceText("Too many attempts. Please wait a moment and try again.");
    case "billing_purchase_invalid_request":
    case "billing_invalid_request":
      return commerceText("Check the plan and email details, then try again.");
    case "billing_auth_required":
    case "billing_purchase_session_invalid":
      return commerceText("This billing access has expired. Sign in again, start a fresh checkout, or contact support.");
    case "billing_account_session_invalid":
      return commerceText("Please sign in again with your purchase email.");
    case "billing_purchase_account_changed":
      return commerceText("Your account changed while reviewing this purchase. Reload the page and confirm your plan and terms again.");
    case "billing_google_pending_missing":
      return commerceText("This Google connection expired. Start again with Google.");
    case "billing_google_fresh_email_login_required":
      return commerceText("Sign in with the verification code just sent to this email before connecting Google.");
    case "billing_google_account_conflict":
      return commerceText("This Google account is already connected to another account. Contact support for help.");
    case "billing_account_login_invalid_code":
      return commerceText("The login code is incorrect or expired.");
    case "billing_account_login_not_configured":
      return commerceText("Account login is not configured for this site yet.");
    case "billing_account_login_delivery_failed":
      return commerceText("The login email could not be sent. Please try again in a moment.");
    case "billing_customer_not_found":
      return commerceText("Billing management is not available for this account yet. Please contact support if you already purchased.");
    case "billing_subscription_upgrade_not_configured":
      return commerceText("Pro upgrade is not configured for this site yet.");
    case "billing_subscription_upgrade_not_available":
      return commerceText("Pro upgrade is only available for active Plus subscriptions.");
    case "billing_subscription_exists":
      return commerceText("You already have an active subscription. Cancel it in Manage billing before starting a different one.");
    case "billing_subscription_checkout_in_progress":
    case "billing_purchase_in_progress":
      return commerceText("Another checkout is already in progress. Continue on the original payment page or check its status here.");
    case "billing_intro_offer_not_eligible":
      return commerceText("This account is not eligible for the first-month offer. You can review Plus at USD $9/month; we will not switch the price automatically.");
    case "billing_offer_expired":
      return commerceText("This offer has ended. Review the current price before starting a new purchase.");
    case "billing_price_confirmation_required":
      return commerceText("Prices have been updated. Reload this page and confirm the current price before continuing.");
    case "billing_pricing_not_configured":
      return commerceText("These prices are not available for purchase yet. Please try again later.");
    case "billing_current_status_invalid":
      return commerceText("The purchase details could not be verified. Please check the original payment page or contact support.");
    case "billing_intro_upgrade_unavailable":
      return commerceText("Pro upgrades are unavailable during the introductory billing period. Your existing subscription is unchanged.");
    case "billing_classic_license_exists":
      return commerceText("This account already owns an active Classic license.");
    case "billing_classic_license_required":
      return commerceText("Classic owner add-ons need an active Classic license on this account.");
    case "billing_classic_purchase_pending":
      return commerceText("A Classic purchase is already in progress on this account.");
    case "billing_classic_not_configured":
    case "billing_classic_addon_not_configured":
      return commerceText("This purchase is not configured for this site yet.");
    case "billing_checkout_rate_limited":
      return commerceText("Too many checkouts were started recently. Please wait a moment and try again.");
    case "billing_provider_unavailable":
      return commerceText("The payment provider is temporarily unavailable. Please try again in a moment.");
    case "billing_portal_configuration_invalid":
      return commerceText("Billing management is temporarily unavailable while account settings are updated.");
    case "billing_account_invalid_request":
      return commerceText("Check the email and code, then try again.");
    case "billing_not_configured":
    case "billing_api_not_configured":
      return commerceText("Checkout is not configured for this site yet.");
    case "billing_network_error":
      return commerceText("The billing service could not be reached. Please check your connection and try again.");
    case "billing_checkout_missing_url":
      return commerceText("Checkout was created without a redirect URL. Please contact support.");
    default:
      return commerceText("Something went wrong while preparing checkout. Please try again or contact support.");
  }
}

function rememberPurchase(input) {
  writeSessionValue(PURCHASE_INTENT_STORAGE_KEY, input.purchaseIntentId);
  writeSessionValue(PURCHASE_PLAN_STORAGE_KEY, publicPlanSlug(input.plan));
  writeSessionValue(PURCHASE_INTERVAL_STORAGE_KEY, input.interval ?? "");
  writeSessionValue(PURCHASE_KIND_STORAGE_KEY, input.subscriptionKind ?? "");
  writeSessionValue(PURCHASE_OFFER_STORAGE_KEY, input.offer ?? "");
}

function purchaseEntrySurface() {
  if (readPurchaseHandoffToken()) return "desktop_handoff";
  try {
    const referrer = new URL(document.referrer);
    if (referrer.origin === window.location.origin) {
      if (/^\/(?:(?:zh-CN|zh-TW|ja|de|fr|es|pt-BR)\/)?pricing\/?$/.test(referrer.pathname)) return "pricing";
      if (referrer.pathname === "/billing/cancel/") return "billing_cancel";
    }
  } catch {
    // Referrer may be suppressed; this is an attribution hint, not identity.
  }
  return "direct_unknown";
}

function purchaseHrefFromRememberedSelection(fallback) {
  const plan = readSessionValue(PURCHASE_PLAN_STORAGE_KEY);
  const interval = readSessionValue(PURCHASE_INTERVAL_STORAGE_KEY);
  const kind = readSessionValue(PURCHASE_KIND_STORAGE_KEY);
  const params = new URLSearchParams();
  if (plan) params.set("plan", publicPlanSlug(normalizePlanCode(plan) ?? plan));
  if (interval) params.set("interval", interval);
  if (kind === "classic_addon") params.set("subscriptionKind", kind);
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

  button.textContent = button.dataset.defaultLabel ?? commerceText("Continue to secure checkout");
  button.disabled = false;
}

function showMessage(element, text, tone) {
  if (!(element instanceof HTMLElement)) return;
  element.hidden = text.trim().length === 0;
  element.textContent = text;
  element.dataset.tone = tone;
}

function setText(root, selector, text) {
  const element = root.querySelector(selector);
  if (element) element.textContent = text;
}

function commerceText(key, values = {}) {
  return globalThis.WireMagicCommerceLocale?.text(key, values) ?? key.replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match);
}
function commerceQuote(quote) {
  return globalThis.WireMagicCommerceLocale?.quote(quote) ?? quote;
}
function siteLanguageHref(href) {
  const language = globalThis.WireMagicSiteLanguage;
  return language ? language.href(href, language.locale, window.location.href, language.commerce) : href;
}
