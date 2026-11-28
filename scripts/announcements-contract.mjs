/**
 * @file announcements-contract — Validates the desktop plain-text announcement feed.
 * @module website/scripts
 */

export const ANNOUNCEMENTS_MAX_BYTES = 65_536;
const ID = /^[a-z0-9][a-z0-9._-]{0,95}$/u;
const TEXT = /^[^<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+$/u;
const ACTIONS = new Set(["release_notes", "download", "help", "pricing"]);
const KINDS = new Set(["feature", "maintenance", "promotion"]);
const REQUIRED = ["id", "kind", "important", "startsAt", "expiresAt", "title", "body"];
const OPTIONAL = ["action", "minAppVersion", "maxAppVersion", "releaseVersion"];

function object(value, required, optional = []) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object.");
  if (required.some((key) => !Object.hasOwn(value, key))) throw new Error("Missing required field.");
  if (Object.keys(value).some((key) => !required.includes(key) && !optional.includes(key))) throw new Error("Unknown field.");
}
function version(value) {
  if (typeof value !== "string" || value.length > 80 || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u.test(value)) throw new Error("Expected a stable app version.");
  const parts = value.split(".").map(Number);
  if (parts.some((part) => !Number.isSafeInteger(part))) throw new Error("Version component is too large.");
  return parts;
}
function compare(left, right) {
  for (let i = 0; i < 3; i += 1) if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  return 0;
}
function timestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 19) !== value.slice(0, 19)) throw new Error("Expected a valid UTC timestamp.");
  return Date.parse(value);
}
function translated(value, max) {
  object(value, ["zh-CN", "en"]);
  for (const language of ["zh-CN", "en"]) {
    if (typeof value[language] !== "string" || value[language].length < 1 || value[language].length > max || !TEXT.test(value[language])) throw new Error("Expected bounded plain text in both app languages.");
  }
}

/** Keep this deployed-feed contract aligned with desktop newsIpcContract.ts. */
export function validateAnnouncements(bytes) {
  if (bytes.byteLength > ANNOUNCEMENTS_MAX_BYTES) throw new Error("Announcement feed exceeds 64 KiB.");
  const feed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  object(feed, ["schemaVersion", "items"]);
  if (feed.schemaVersion !== 1 || !Array.isArray(feed.items) || feed.items.length > 32) throw new Error("Expected schemaVersion 1 and at most 32 announcements.");
  const ids = new Set();
  for (const item of feed.items) {
    object(item, REQUIRED, OPTIONAL);
    if (typeof item.id !== "string" || !ID.test(item.id) || ids.has(item.id)) throw new Error("Expected unique, bounded announcement IDs.");
    ids.add(item.id);
    if (!KINDS.has(item.kind) || typeof item.important !== "boolean") throw new Error("Invalid announcement kind or importance.");
    if (timestamp(item.startsAt) >= timestamp(item.expiresAt)) throw new Error("Announcement expiry must follow its start.");
    translated(item.title, 120);
    translated(item.body, 2_000);
    if (Object.hasOwn(item, "action") && !ACTIONS.has(item.action)) throw new Error("Unknown action; arbitrary URLs are forbidden.");
    for (const key of ["minAppVersion", "maxAppVersion", "releaseVersion"]) if (Object.hasOwn(item, key)) version(item[key]);
    if (item.minAppVersion && item.maxAppVersion && compare(version(item.minAppVersion), version(item.maxAppVersion)) > 0) throw new Error("Inverted app version range.");
  }
  return feed;
}

export function renderAnnouncementsPreview(feed) {
  const escape = (value) => String(value).replace(/[&<>"']/gu, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cards = feed.items.map((item) => `<article><small>${escape(item.id)} · ${escape(item.kind)}${item.important ? " · important" : ""}</small><p class="time">${escape(item.startsAt)} → ${escape(item.expiresAt)}</p><div class="languages">${["zh-CN", "en"].map((language) => `<section lang="${language}"><h2>${escape(item.title[language])}</h2><p>${escape(item.body[language])}</p>${item.action ? `<span class="action">${escape(item.action)}</span>` : ""}</section>`).join("")}</div></article>`).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Announcement preview</title><style>body{max-width:920px;margin:40px auto;padding:0 24px;background:#f4f5f7;color:#222;font:16px/1.6 system-ui}article{background:white;border:1px solid #ddd;border-radius:12px;padding:24px;margin:20px 0}small,.time{color:#666;font-size:13px}.languages{display:grid;grid-template-columns:1fr 1fr;gap:28px}h2{font-size:20px}p{white-space:pre-wrap}.action{border:1px solid #bbb;border-radius:6px;padding:5px 10px}@media(max-width:600px){.languages{grid-template-columns:1fr}}</style><h1>Announcement preview</h1>${cards || "<p>No announcements.</p>"}</html>`;
}
