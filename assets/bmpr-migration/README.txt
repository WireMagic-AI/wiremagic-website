WireMagic — open and edit a three-page BMPR project
====================================================

You can open a local BMPR file, edit it and save a separate WireMagic project
for free on macOS or Windows. No account or Balsamiq installation is required.
WireMagic does not write changes back to the original BMPR. Free PNG and PDF
exports carry a small WireMagic mark.

Try it
------
1. Download account-settings-migration.bmpr. In WireMagic, choose File > Open.
2. Check the import report and look at the sidebar on all three pages.
3. Save a separate .wiremagic file. Compare it with
   account-settings-imported.wiremagic, the untouched import.
4. On Team members, ungroup the page and navigation groups to reach individual
   controls. Widen the sidebar labels if their text is clipped. Edit the page
   title and description, save, close and open your copy again.
5. Compare account-settings-edited.wiremagic. The example adds 12 px to the
   width of each of the five sidebar labels on every page. The first title
   becomes "Team directory" and the line below it becomes
   "Manage the people in your workspace."

Evidence and limits
-------------------
The three account settings screens are an excerpt from the WireMagic team's
SymbolsAndOthers.bmpr test project. Names and example.com addresses are test
data. The Balsamiq 4.8.6 original exports were checked on September 20, 2026.
The BMPR file is unchanged. Its SHA-256 is
087f530a895e41fe56a63ee79e0e6c6691ecb470d6d423c614bb9d479adc3588.

On December 19, 2026 we tested the public file on macOS with the WireMagic
1.3.0 source. An offline test harness ran the app's parser, canvas, native file
writer, reader and PNG exporter. Both projects passed the file integrity check.
The edited project retained all three pages, the new text and the wider labels.

The import report listed 140 controls, 43 groups and no warnings. Some sidebar
labels were still clipped in the untouched import. After ungrouping, the sidebar
meets the header a few pixels higher. Always compare your own screens. This
file has no Symbols, alternate versions or image resources.

balsamiq-*.png, wiremagic-*.png and edited-*.png are full exports of the
original, untouched import and adjusted copy. Open the full images to see the
entire canvas. The 28-second video is an edited sequence of exports.

WireMagic is an independent product. Balsamiq is a trademark of its owner.
