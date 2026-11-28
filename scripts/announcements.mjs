/**
 * @file announcements — Checks operational copy or writes a local, non-interactive preview.
 * @module website/scripts
 */

import { readFile, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ANNOUNCEMENTS_MAX_BYTES, renderAnnouncementsPreview, validateAnnouncements } from "./announcements-contract.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [command, ...args] = process.argv.slice(2);
if (!["check", "preview"].includes(command)) throw new Error("Use check or preview.");
const options = {};
for (let i = 0; i < args.length; i += 2) {
  if (!["--input", "--output"].includes(args[i]) || !args[i + 1] || Object.hasOwn(options, args[i])) throw new Error("Use --input <file> and --output <absolute preview file>.");
  options[args[i]] = args[i + 1];
}
const input = resolve(root, options["--input"] ?? "app-content/announcements.v1.json");
if ((await stat(input)).size > ANNOUNCEMENTS_MAX_BYTES) throw new Error("Announcement feed exceeds 64 KiB.");
const feed = validateAnnouncements(await readFile(input));
if (command === "preview") {
  const output = options["--output"];
  const inside = output && relative(root, resolve(output));
  if (!output || !isAbsolute(output) || inside === "" || (inside && inside !== ".." && !inside.startsWith(`..${sep}`) && !isAbsolute(inside))) throw new Error("Preview output must be an absolute path outside the public website checkout.");
  await writeFile(output, renderAnnouncementsPreview(feed), { encoding: "utf8", flag: "wx", mode: 0o600 });
  console.log(`Preview: ${output}`);
} else if (options["--output"]) throw new Error("--output is only available for preview.");
console.log(`Announcement feed valid: ${feed.items.length} item(s).`);
