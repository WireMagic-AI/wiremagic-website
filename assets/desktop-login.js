/**
 * @file desktop-login — Keep a short-lived desktop request in its initiating browser tab.
 * @module website/assets
 *
 * Read and clear the fragment before account analytics. A browser session can
 * authorize the displayed account only via a separate, deliberate click.
 */
(function prepareDesktopLogin() {
  "use strict";
  const key = "wiremagic.desktop-request.v1";
  const prefix = "#desktop-google-v1=";
  const current = window.location;
  const first = current.hash.startsWith(prefix);
  const secret = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u;
  const now = Date.now();
  let saved, request;
  try {
    saved = window.sessionStorage.getItem(key);
    window.sessionStorage.removeItem(key);
  } catch { window.WireMagicPrivateAccountFlow = true; }
  if (!first && !saved) return;
  window.WireMagicPrivateAccountFlow = true;
  if (first) {
    const fragment = current.hash.slice(prefix.length);
    history.replaceState(null, "", current.pathname + current.search);
    if (current.search) return;
    const parts = fragment.split(".");
    if (parts.length !== 3) return;
    const [challenge, state, port] = parts;
    request = { challenge, state, port, until: now + 600000 };
  } else {
    try { request = JSON.parse(saved); } catch { return; }
  }
  if (window.top !== window || current.pathname !== "/account/" ||
      !request || typeof request !== "object" ||
      typeof request.challenge !== "string" || !secret.test(request.challenge) ||
      typeof request.state !== "string" || !secret.test(request.state) ||
      typeof request.port !== "string" || !/^[1-9][0-9]{3,4}$/u.test(request.port) ||
      Number(request.port) < 1024 || Number(request.port) > 65535 ||
      !Number.isSafeInteger(request.until) || request.until <= now || request.until > now + 600000 ||
      (!first && (current.hash || (current.search && current.search !== "?google=pending")))) return;
  const { challenge, state, port, until } = request;
  let active = true;
  const pending = current.search === "?google=pending";
  const clear = () => {
    active = false;
    try { window.sessionStorage.removeItem(key); } catch { /* Already discarded. */ }
  };
  const remember = () => {
    if (!active || Date.now() >= until) return false;
    try {
      window.sessionStorage.setItem(key, JSON.stringify({ challenge, state, port, until }));
      return true;
    } catch { clear(); return false; }
  };
  window.addEventListener("pagehide", () => { active = false; }, { once: true });
  window.WireMagicDesktopLogin = {
    clear,
    remember,
    connect({ page, api, google, text, show }) {
      const expected = current.origin === "https://wiremagic.ai" ? "https://api.wiremagic.ai"
        : current.origin === "https://staging.wiremagic.ai" ? "https://staging-api.wiremagic.ai" : null;
      if (!expected || api !== expected || !google) { clear(); return null; }
      const panel = page.querySelector("[data-desktop-approval]");
      if (!panel) { clear(); return null; }
      const approve = panel.querySelector("[data-desktop-confirm]");
      const cancel = panel.querySelector("[data-desktop-cancel]");
      const notice = panel.querySelector("[data-desktop-message]");
      const emailLabel = panel.querySelector("[data-desktop-identity]");
      const failed = () => {
        clear();
        approve.disabled = true;
        notice.textContent = text("Return to WireMagic and start sign-in again.");
      };
      let identity;
      let sending = false;
      cancel.addEventListener("click", () => {
        clear();
        current.replace("/account/");
      });
      window.addEventListener("pageshow", event => { if (event.persisted) failed(); });
      approve.addEventListener("click", async () => {
        if (sending) return;
        if (!active || !identity || Date.now() >= until || emailLabel.textContent !== identity.email) {
          failed();
          return;
        }
        sending = true;
        approve.disabled = true;
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 10000);
        try {
          const response = await fetch(api + "/billing/account/desktop/authorize", {
            method: "POST", credentials: "include", cache: "no-store", redirect: "error",
            signal: controller.signal, referrerPolicy: "no-referrer",
            headers: { "Content-Type": "application/json", "X-WireMagic-Action": "desktop-authorize" },
            body: JSON.stringify({ challenge, state, accountId: identity.id, email: identity.email })
          });
          if (!response.ok) { failed(); return; }
          const result = await response.json();
          if (!active || Date.now() >= until || typeof result?.code !== "string" || !secret.test(result.code)) {
            failed();
            return;
          }
          clear();
          current.replace("http://127.0.0.1:" + port + "/complete#" + result.code + "." + state);
        } catch { failed(); } finally { window.clearTimeout(timer); }
      });
      return {
        start() {
          if (!first || !remember()) return;
          current.replace(google);
        },
        confirm(account) {
          if (!active || pending || !account?.id || !account?.email) return false;
          if (Date.now() >= until) { clear(); return false; }
          identity = { id: account.id, email: account.email };
          emailLabel.textContent = identity.email;
          show();
          approve.focus();
          return true;
        }
      };
    }
  };
})();
