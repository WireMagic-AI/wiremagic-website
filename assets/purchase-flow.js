/**
 * @file purchase-flow — Confirmed purchase attempts and bounded cookie-based recovery.
 * @module website/assets
 *
 * Owns: in-memory confirmation snapshots, request ordering, and redirect validation.
 * Does not own: DOM, storage, HTTP, eligibility, prices, or payment authority.
 */
(function installPurchaseFlow(global) {
  "use strict";

  const RECONFIRM_CODES = new Set([
    "billing_intro_offer_not_eligible",
    "billing_offer_expired",
    "billing_price_confirmation_required"
  ]);
  const CONFLICT_CODES = new Set([
    "billing_subscription_checkout_in_progress",
    "billing_purchase_in_progress"
  ]);
  const CLOSED_CODES = new Set([
    "billing_pricing_not_configured",
    "billing_intro_upgrade_unavailable"
  ]);

  /**
   * Requests resolve decoded JSON (including ok:true) or reject with {code,status}.
   * submit accepts {selection,email,emailConfirmation,handoffToken?,disclosure}.
   * selection is from WireMagicPurchasePricing.makeSelection. Callbacks receive
   * frozen state/snapshots; email and handoff data live only in this controller.
   * onAccepted(snapshot,intentId) fires once per observed successful start intent.
   * onRedirect(url,snapshot) owns navigation; onFailure(stage,snapshot,error)
   * receives only a bounded error code/status, never an HTTP response body.
   * retry only reads current status; resume explicitly opens the original checkout.
   * entryMode=new_purchase allows only the first bootstrap's validated terminal
   * result to open fresh confirmation; status/recovery is the default.
   * All methods resolve the latest state; no method silently changes an offer.
   */
  function createController(options) {
    let epoch = 0;
    let disposed = false;
    let operation = null;
    let snapshot = null;
    let current = null;
    let knownIntentId = null;
    let failure = null;
    let bootstrapDispatched = false;
    const acceptedIntents = new Set();
    let state = buildState("bootstrap", null);

    function buildState(phase, error) {
      return Object.freeze({
        phase,
        current,
        snapshot,
        error,
        canSubmit: phase === "new",
        canRetry: ["ready", "recoverable", "processing", "blocked"].includes(phase),
        canResume: phase === "recoverable" || (phase === "ready" && Boolean(knownReady())),
        canChangePlan: phase === "recoverable" && current?.status === "checkout_created" && Boolean(current.pricing),
        canReconfirm: phase === "reconfirm" || phase === "terminal"
      });
    }

    function publish(phase, error = null) {
      state = buildState(phase, error);
      options.onState?.(state);
      return state;
    }

    function live(sequence) {
      return !disposed && sequence === epoch;
    }

    function recordFailure(stage, error) {
      const bounded = boundedError(error);
      failure = Object.freeze({ stage, error: bounded });
      options.onFailure?.(stage, snapshot, bounded);
      return bounded;
    }

    function knownReady() {
      return current?.kind === "ready" && snapshot &&
        knownIntentId === current.purchaseIntentId &&
        snapshot.selection.plan === current.plan &&
        snapshot.selection.interval === current.interval;
    }

    function acceptCurrent(parsed, allowTerminalEntry = false) {
      current = immutableCopy(parsed);
      if (allowTerminalEntry && current.kind === "terminal") {
        // Retain the authoritative history without presenting its quote as the
        // new purchase. This transition never creates a checkout or reuses consent.
        snapshot = null;
        knownIntentId = null;
        return publish("new");
      }
      if (current.kind === "recoverable" || current.kind === "processing" ||
          current.kind === "terminal") {
        // Only a proven ready intent may retain this page's confirmation. All
        // other statuses describe server state, never an attempted email/quote.
        snapshot = current.selection
          ? immutableCopy({ selection: current.selection, recovered: true }) : null;
        knownIntentId = null;
        return publish(current.kind, failure?.error ?? null);
      }
      if (current.kind !== "ready") {
        return publish("blocked", boundedError({ code: "billing_purchase_invalid_status" }));
      }
      if (failure && (CONFLICT_CODES.has(failure.error.code) ||
          CLOSED_CODES.has(failure.error.code))) {
        return publish("blocked", failure.error);
      }
      if (failure && RECONFIRM_CODES.has(failure.error.code)) {
        return publish("reconfirm", failure.error);
      }
      if (knownReady()) return publish("ready", failure?.error ?? null);
      knownIntentId = null;
      // A lost start response provides no proof that the cookie belongs to the
      // attempted email. A fresh confirmation must go through start again.
      if (snapshot) {
        return publish("reconfirm", failure?.error ??
          boundedError({ code: "billing_purchase_reconfirmation_required" }));
      }
      return publish("new");
    }

    async function queryCurrent(sequence, allowTerminalEntry = false) {
      operation = "query";
      publish("bootstrap", failure?.error ?? null);
      let parsed;
      try {
        parsed = options.pricing.parseCurrent(await options.requestCurrent());
      } catch (error) {
        if (!live(sequence)) return state;
        operation = null;
        if (isNoCurrent(error)) {
          current = null;
          knownIntentId = null;
          if (failure && (CONFLICT_CODES.has(failure.error.code) ||
              CLOSED_CODES.has(failure.error.code))) {
            return publish("blocked", failure.error);
          }
          if (snapshot) return publish("reconfirm", failure?.error ?? null);
          return publish("new");
        }
        const bounded = boundedError(error);
        options.onFailure?.("purchase_status", snapshot, bounded);
        return publish("blocked", bounded);
      }
      if (!live(sequence)) return state;
      operation = null;
      return acceptCurrent(parsed, allowTerminalEntry);
    }

    async function openCheckout(sequence) {
      operation = "checkout";
      publish("opening");
      let url;
      try {
        const body = options.pricing.checkoutBody(snapshot.selection);
        const result = await options.requestCheckout(body);
        if (!live(sequence)) return state;
        if (result?.ok !== true || !isStripeCheckoutUrl(result.url)) {
          throw codedError("billing_checkout_invalid_url");
        }
        url = result.url;
      } catch (error) {
        if (!live(sequence)) return state;
        recordFailure("checkout_session", error);
        return queryCurrent(sequence);
      }
      if (!live(sequence)) return state;
      operation = null;
      failure = null;
      publish("redirecting");
      options.onRedirect?.(url, snapshot);
      return state;
    }

    function freezeConfirmation(payload) {
      if (!payload || !payload.selection) {
        throw codedError("billing_price_confirmation_required");
      }
      const selection = options.pricing.makeSelection(payload.selection);
      if (!sameSelection(selection, payload.selection) ||
          (selection.plan === "classic" && selection.catalog !== options.pricing.signatureCatalog)) {
        throw codedError("billing_price_confirmation_required");
      }
      const consent = payload.disclosure;
      const expectedDisclosure = selection.catalog === options.pricing.signatureCatalog
        ? options.pricing.signatureDisclosure : options.pricing.disclosure;
      if (consent?.version !== expectedDisclosure ||
          consent.termsAccepted !== true || consent.refundPolicyAccepted !== true ||
          consent.immediateDeliveryRequested !== true) {
        throw codedError("billing_purchase_invalid_confirmation");
      }
      const email = normalizeEmail(payload.email);
      const emailConfirmation = normalizeEmail(payload.emailConfirmation);
      if (!email || email !== emailConfirmation) {
        throw codedError("billing_purchase_invalid_confirmation");
      }
      const handoffToken = payload.handoffToken;
      if (handoffToken != null && handoffToken !== "" &&
          (typeof handoffToken !== "string" || handoffToken.length < 24 ||
           handoffToken.length > 2048 || !/^wm_handoff_[A-Za-z0-9._-]+$/u.test(handoffToken))) {
        throw codedError("billing_purchase_invalid_confirmation");
      }
      return immutableCopy({
        selection,
        email,
        emailConfirmation,
        ...(handoffToken ? { handoffToken } : {}),
        disclosure: {
          version: consent.version,
          termsAccepted: true,
          refundPolicyAccepted: true,
          immediateDeliveryRequested: true
        }
      });
    }

    return Object.freeze({
      getState() { return state; },
      async bootstrap() {
        if (disposed || operation === "start" || operation === "checkout" ||
            state.phase === "redirecting") return state;
        const allowTerminalEntry = !bootstrapDispatched && options.entryMode === "new_purchase";
        bootstrapDispatched = true;
        return queryCurrent(++epoch, allowTerminalEntry);
      },
      async submit(payload) {
        if (disposed || operation || !state.canSubmit) return state;
        let confirmed;
        try {
          confirmed = freezeConfirmation(payload);
        } catch (error) {
          const bounded = boundedError(error);
          options.onFailure?.("form_validation", null, bounded);
          return publish(RECONFIRM_CODES.has(bounded.code) ? "reconfirm" : "new", bounded);
        }
        const sequence = ++epoch;
        current = null;
        snapshot = confirmed;
        knownIntentId = null;
        failure = null;
        operation = "start";
        publish("starting");
        const body = {
          plan: snapshot.selection.plan,
          ...(snapshot.selection.interval ? { interval: snapshot.selection.interval } : {}),
          email: snapshot.email,
          emailConfirmation: snapshot.emailConfirmation,
          ...(snapshot.handoffToken ? { handoffToken: snapshot.handoffToken } : {}),
          disclosure: snapshot.disclosure
        };
        let result;
        try {
          result = await options.requestStart(body);
          if (!live(sequence)) return state;
          if (!isStartResult(result)) throw codedError("billing_purchase_invalid_response");
        } catch (error) {
          if (!live(sequence)) return state;
          recordFailure("purchase_start", error);
          return queryCurrent(sequence);
        }
        knownIntentId = result.purchaseIntentId;
        current = immutableCopy({
          kind: "ready", status: "ready_for_checkout",
          purchaseIntentId: result.purchaseIntentId, expiresAt: result.expiresAt,
          plan: snapshot.selection.plan, interval: snapshot.selection.interval,
          subscriptionKind: null, selection: null, pricing: null
        });
        if (!acceptedIntents.has(knownIntentId)) {
          acceptedIntents.add(knownIntentId);
          options.onAccepted?.(snapshot, knownIntentId);
        }
        return openCheckout(sequence);
      },
      async resume() {
        if (disposed || operation || !state.canResume || !snapshot?.selection) return state;
        failure = null;
        return openCheckout(++epoch);
      },
      async retry() {
        if (disposed || operation || !state.canRetry) return state;
        return queryCurrent(++epoch);
      },
      async changePlan() {
        if (disposed || operation || !state.canChangePlan) return state;
        const sequence = ++epoch;
        operation = "abandon";
        publish("changing");
        try {
          const result = await options.requestAbandon();
          if (!live(sequence)) return state;
          if (result?.ok !== true || result.status !== "expired") {
            throw codedError("billing_checkout_change_invalid_response");
          }
        } catch (error) {
          if (!live(sequence)) return state;
          recordFailure("checkout_abandon", error);
          return queryCurrent(sequence);
        }
        failure = null;
        const updated = await queryCurrent(sequence);
        if (updated.phase === "terminal" && updated.current?.status === "expired") {
          options.onAbandoned?.(updated.current.selection);
        }
        return updated;
      },
      reconfirm() {
        if (disposed || operation || !state.canReconfirm) return state;
        ++epoch;
        snapshot = null;
        current = null;
        knownIntentId = null;
        failure = null;
        return publish("new");
      },
      dispose() {
        disposed = true;
        ++epoch;
        operation = null;
        snapshot = null;
        current = null;
        knownIntentId = null;
        failure = null;
        state = buildState("blocked", boundedError({ code: "billing_purchase_disposed" }));
      }
    });
  }

  function immutableCopy(value) {
    if (value === null || typeof value !== "object") return value;
    const copy = Array.isArray(value) ? value.map(immutableCopy) :
      Object.fromEntries(Object.entries(value).map(([key, item]) => [key, immutableCopy(item)]));
    return Object.freeze(copy);
  }

  function sameSelection(a, b) {
    return Boolean(a && b && ["plan", "interval", "subscriptionKind", "offer", "catalog"]
      .every((field) => a[field] === b[field]));
  }

  function normalizeEmail(value) {
    if (typeof value !== "string") return null;
    const email = value.trim().toLowerCase();
    return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) ? email : null;
  }

  function isStartResult(result) {
    return result?.ok === true && result.status === "ready_for_checkout" &&
      typeof result.purchaseIntentId === "string" && result.purchaseIntentId.length <= 120 &&
      /^bpint_[A-Za-z0-9._-]+$/u.test(result.purchaseIntentId) &&
      typeof result.expiresAt === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u.test(result.expiresAt) &&
      Number.isFinite(Date.parse(result.expiresAt)) &&
      new Date(result.expiresAt).toISOString().slice(0, 19) === result.expiresAt.slice(0, 19);
  }

  function isStripeCheckoutUrl(value) {
    if (typeof value !== "string") return false;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.hostname === "checkout.stripe.com" &&
        url.port === "" && url.username === "" && url.password === "";
    } catch {
      return false;
    }
  }

  function isNoCurrent(error) {
    return error?.status === 401 && ["billing_auth_required", "billing_purchase_session_missing", "billing_account_session_invalid", "billing_purchase_session_invalid", "billing_purchase_account_changed"]
      .includes(error.code);
  }

  function codedError(code) {
    return Object.assign(new Error(code), { code });
  }

  function boundedError(error) {
    return Object.freeze({
      code: typeof error?.code === "string" && /^billing_[a-z0-9_]{1,90}$/u.test(error.code)
        ? error.code : "billing_network_error",
      status: Number.isInteger(error?.status) && error.status >= 100 && error.status <= 599
        ? error.status : 0
    });
  }

  global.WireMagicPurchaseFlow = Object.freeze({ createController });
})(globalThis);
