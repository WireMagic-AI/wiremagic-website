/**
 * @file account-devices.test — deterministic website device manager tests
 * @module website/scripts
 */

import assert from "node:assert/strict";
import test from "node:test";

await import("../assets/account-devices.js");
const accountDevices = globalThis.WireMagicAccountDevices;

test("controller covers loading, release, refresh, and error states", async () => {
  const states = [];
  let releaseRef = "";
  const responses = [
    { ok: true, devices: [], activeCount: 0, deviceLimit: 2 },
    { ok: true, devices: [], activeCount: 0, deviceLimit: 2 }
  ];
  const controller = accountDevices.createController({
    loadDevices: async () => responses.shift(),
    releaseDevice: async (deviceRef) => {
      releaseRef = deviceRef;
    },
    confirmRelease: () => true,
    view: {
      renderReset: () => states.push("reset"),
      renderLoading: () => states.push("loading"),
      renderDevices: () => states.push("ready"),
      renderError: () => states.push("error"),
      renderReleasing: () => states.push("releasing"),
      renderReleaseError: () => states.push("release-error"),
      renderReleaseSuccess: () => states.push("released")
    }
  });

  await controller.refresh();
  assert.equal(await controller.release({ deviceRef: "pds_test" }), true);
  assert.equal(releaseRef, "pds_test");
  assert.deepEqual(states, ["loading", "ready", "releasing", "loading", "ready", "released"]);

  const failing = accountDevices.createController({
    loadDevices: async () => {
      throw new Error("offline");
    },
    releaseDevice: async () => {},
    confirmRelease: () => true,
    view: {
      renderReset: () => states.push("reset"),
      renderLoading: () => states.push("loading"),
      renderDevices: () => states.push("ready"),
      renderError: () => states.push("error"),
      renderReleasing: () => states.push("releasing"),
      renderReleaseError: () => states.push("release-error"),
      renderReleaseSuccess: () => states.push("released")
    }
  });
  await assert.rejects(failing.refresh(), /offline/u);
  assert.equal(states.at(-1), "error");
});

test("a completed release stays successful when the follow-up list refresh fails", async () => {
  const states = [];
  const controller = accountDevices.createController({
    loadDevices: async () => {
      throw new Error("refresh unavailable");
    },
    releaseDevice: async () => {},
    confirmRelease: () => true,
    view: {
      renderReset: () => states.push("reset"),
      renderLoading: () => states.push("loading"),
      renderDevices: () => states.push("ready"),
      renderError: () => states.push("error"),
      renderReleasing: () => states.push("releasing"),
      renderReleaseError: () => states.push("release-error"),
      renderReleaseSuccess: (refreshed) => states.push(refreshed ? "released" : "released-stale")
    }
  });

  assert.equal(await controller.release({ deviceRef: "pds_test" }), true);
  assert.deepEqual(states, ["releasing", "loading", "error", "released-stale"]);
});

test("device release analytics reports terminal outcome without a device reference", async () => {
  const outcomes = [];
  const view = {
    renderReset: () => {},
    renderLoading: () => {},
    renderDevices: () => {},
    renderError: () => {},
    renderReleasing: () => {},
    renderReleaseError: () => {},
    renderReleaseSuccess: () => {}
  };
  const success = accountDevices.createController({
    loadDevices: async () => ({ devices: [], activeCount: 0, deviceLimit: 2 }),
    releaseDevice: async () => {},
    confirmRelease: () => true,
    onReleaseCompleted: (...args) => outcomes.push(args),
    view
  });
  assert.equal(await success.release({ deviceRef: "pds_private_success" }), true);
  assert.deepEqual(outcomes, [["succeeded"]]);

  const releaseError = new Error("provider unavailable");
  releaseError.code = "billing_account_server_error";
  const failure = accountDevices.createController({
    loadDevices: async () => ({ devices: [], activeCount: 0, deviceLimit: 2 }),
    releaseDevice: async () => {
      throw releaseError;
    },
    confirmRelease: () => true,
    onReleaseCompleted: (...args) => outcomes.push(args),
    view
  });
  assert.equal(await failure.release({ deviceRef: "pds_private_failure" }), false);
  assert.deepEqual(outcomes.at(-1), ["failed", releaseError]);
  assert.doesNotMatch(JSON.stringify(outcomes), /pds_private/u);
});

test("reset clears account data and suppresses an older account response", async () => {
  const states = [];
  let resolveLoad;
  const controller = accountDevices.createController({
    loadDevices: () => new Promise((resolve) => {
      resolveLoad = resolve;
    }),
    releaseDevice: async () => {},
    confirmRelease: () => true,
    view: {
      renderReset: () => states.push("reset"),
      renderLoading: () => states.push("loading"),
      renderDevices: () => states.push("ready"),
      renderError: () => states.push("error"),
      renderReleasing: () => states.push("releasing"),
      renderReleaseError: () => states.push("release-error"),
      renderReleaseSuccess: () => states.push("released")
    }
  });

  const pending = controller.refresh();
  controller.reset();
  resolveLoad({ ok: true, devices: [{ deviceName: "Previous owner" }] });
  await pending;

  assert.deepEqual(states, ["loading", "reset"]);
});

test("view renders an untrusted device name as text and provides a useful zero state", () => {
  const document = new FakeDocument();
  const list = document.createElement("div");
  const status = document.createElement("p");
  const count = document.createElement("p");
  const view = accountDevices.createView({
    document,
    list,
    status,
    count,
    platformLabel: () => "macOS",
    formatLastSeen: () => "today"
  });
  const deviceName = "<img src=x onerror=alert(1)>";

  view.renderDevices(
    {
      devices: [
        {
          deviceRef: "pds_test",
          deviceName,
          platform: "mac",
          appVersion: "1.0.0",
          lastSeenAt: "2026-07-25T00:00:00.000Z"
        },
        {
          deviceRef: "pds_fallback",
          platform: "mac",
          appVersion: "1.0.0",
          lastSeenAt: "2026-07-24T00:00:00.000Z"
        }
      ],
      activeCount: 2,
      deviceLimit: 2
    },
    () => {}
  );
  assert.deepEqual(
    findTags(list, "h3").map((element) => element.textContent),
    [deviceName, "macOS device"]
  );
  assert.equal(count.textContent, "2 active · plan limit 2");
  assert.equal(
    findTag(list, "button")?.attributes["aria-label"],
    `Remove access from ${deviceName}`
  );

  view.renderLoading();
  assert.equal(list.children.length, 0);
  assert.equal(count.textContent, "");

  view.renderDevices({ devices: [], activeCount: 0, deviceLimit: 0 }, () => {});
  assert.equal(
    list.children[0]?.textContent,
    "No device is currently using Professional access. " +
      "Free Basic sign-in does not use a Professional device slot."
  );
  view.renderReset();
  assert.equal(list.children.length, 0);
  view.renderReleaseSuccess(false);
  assert.match(status.textContent, /Access removed.*Recheck access/u);
});

test("release request carries the fixed action header and opaque reference only", () => {
  const request = accountDevices.deviceReleaseRequest("pds_test");
  assert.deepEqual(request, {
    method: "POST",
    body: JSON.stringify({ deviceRef: "pds_test" }),
    headers: { "X-WireMagic-Action": "account-device-release" }
  });
});

class FakeDocument {
  createElement(tagName) {
    return new FakeElement(tagName);
  }
}

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.textContent = "";
    this.hidden = false;
    this.disabled = false;
  }

  append(...children) {
    this.children.push(...children);
  }

  replaceChildren(...children) {
    this.children = [...children];
  }

  addEventListener() {}

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  querySelectorAll(selector) {
    const matches = [];
    for (const child of this.children) {
      if (selector === "button[data-device-ref]" && child.tagName === "button"
          && typeof child.dataset.deviceRef === "string") matches.push(child);
      matches.push(...child.querySelectorAll(selector));
    }
    return matches;
  }

  set innerHTML(_value) {
    throw new Error("innerHTML must not be used for device data");
  }
}

function findTag(root, tagName) {
  for (const child of root.children) {
    if (child.tagName === tagName) return child;
    const nested = findTag(child, tagName);
    if (nested) return nested;
  }
  return null;
}

function findTags(root, tagName) {
  const matches = [];
  for (const child of root.children) {
    if (child.tagName === tagName) matches.push(child);
    matches.push(...findTags(child, tagName));
  }
  return matches;
}
