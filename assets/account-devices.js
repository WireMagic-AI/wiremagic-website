/**
 * @file account-devices — Owner-facing professional device list and release UI
 * @module website/assets
 */

(function installAccountDevices(global) {
  "use strict";
  function commerceText(key, values = {}) {
    return global.WireMagicCommerceLocale?.text(key, values) ?? key.replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match);
  }

  function createController(options) {
    let refreshSequence = 0;
    return Object.freeze({
      reset() {
        refreshSequence += 1;
        options.view.renderReset();
      },
      async refresh() {
        const sequence = ++refreshSequence;
        options.view.renderLoading();
        try {
          const result = await options.loadDevices();
          if (sequence !== refreshSequence) return result;
          options.view.renderDevices(result, (device) => this.release(device));
          return result;
        } catch (error) {
          if (sequence === refreshSequence) options.view.renderError(error);
          throw error;
        }
      },
      async release(device) {
        if (!options.confirmRelease(device)) return false;
        options.view.renderReleasing(device.deviceRef);
        try {
          await options.releaseDevice(device.deviceRef);
        } catch (error) {
          options.onReleaseCompleted?.("failed", error);
          options.view.renderReleaseError(error);
          return false;
        }
        options.onReleaseCompleted?.("succeeded");
        try {
          await this.refresh();
          options.view.renderReleaseSuccess(true);
        } catch {
          options.view.renderReleaseSuccess(false);
        }
        return true;
      }
    });
  }

  function createView(options) {
    let latestResult = null;
    let latestRelease = null;

    function renderStatus(message, tone) {
      options.status.textContent = message;
      options.status.dataset.tone = tone;
      options.status.hidden = message === "";
    }

    function clearDeviceContent() {
      options.list.replaceChildren();
      options.count.textContent = "";
    }

    function renderDevices(result, release) {
      latestResult = result;
      latestRelease = release;
      options.list.replaceChildren();
      const devices = Array.isArray(result.devices) ? result.devices : [];
      if (devices.length === 0) {
        const empty = options.document.createElement("p");
        empty.className = "account-device-empty";
        empty.textContent =
          commerceText("No device is currently using Professional access. ") +
          commerceText("Free sign-in does not use a Professional device slot.");
        options.list.append(empty);
      } else {
        devices.forEach((device) => {
          options.list.append(deviceRow(options, device, release));
        });
      }
      const limitCopy =
        result.deviceLimit > 0
          ? commerceText("{count} active · plan limit {limit}", { count: result.activeCount, limit: result.deviceLimit })
          : commerceText("{count} active Professional devices", { count: result.activeCount });
      options.count.textContent = limitCopy;
      renderStatus("", "neutral");
    }

    return Object.freeze({
      renderReset() {
        latestResult = null;
        latestRelease = null;
        clearDeviceContent();
        renderStatus("", "neutral");
      },
      renderLoading() {
        clearDeviceContent();
        renderStatus(commerceText("Loading devices…"), "neutral");
      },
      renderDevices,
      renderError() {
        renderStatus(commerceText("Devices are temporarily unavailable. Try again."), "error");
      },
      renderReleasing(deviceRef) {
        options.list.querySelectorAll("button[data-device-ref]").forEach((button) => {
          button.disabled = true;
          if (button.dataset.deviceRef === deviceRef) button.textContent = commerceText("Removing…");
        });
        renderStatus(commerceText("Removing this device’s paid access…"), "neutral");
      },
      renderReleaseError() {
        if (latestResult && latestRelease) renderDevices(latestResult, latestRelease);
        renderStatus(commerceText("This device could not be removed. Try again."), "error");
      },
      renderReleaseSuccess(refreshed) {
        renderStatus(
          refreshed
            ? commerceText("Access removed. Return to WireMagic and choose “Recheck access”.")
            : commerceText("Access removed, but the list could not refresh. Return to WireMagic and choose “Recheck access”."),
          "success"
        );
      }
    });
  }

  function deviceRow(options, device, release) {
    const row = options.document.createElement("article");
    row.className = "account-device-row";

    const copy = options.document.createElement("div");
    const name = options.document.createElement("h3");
    name.textContent = device.deviceName || commerceText("{platform} device", { platform: options.platformLabel(device.platform) });
    const details = options.document.createElement("p");
    details.textContent =
      `${options.platformLabel(device.platform)} · WireMagic ${device.appVersion}`;
    const activity = options.document.createElement("p");
    activity.className = "account-device-activity";
    activity.textContent = commerceText("Last used {date}", { date: options.formatLastSeen(device.lastSeenAt) });
    copy.append(name, details, activity);

    const button = options.document.createElement("button");
    button.type = "button";
    button.className = "button button-secondary button-small";
    button.dataset.deviceRef = device.deviceRef;
    button.textContent = commerceText("Remove access");
    button.setAttribute("aria-label", commerceText("Remove access from {name}", { name: name.textContent }));
    button.addEventListener("click", () => release(device));
    row.append(copy, button);
    return row;
  }

  function deviceReleaseRequest(deviceRef) {
    return {
      method: "POST",
      body: JSON.stringify({ deviceRef }),
      headers: { "X-WireMagic-Action": "account-device-release" }
    };
  }

  global.WireMagicAccountDevices = Object.freeze({
    createController,
    createView,
    deviceReleaseRequest
  });
})(globalThis);
