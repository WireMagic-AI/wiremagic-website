# WireMagic Website

Source snapshot of the static site deployed at [wiremagic.ai](https://wiremagic.ai) —
the marketing and account site for [WireMagic](https://wiremagic.ai), the
AI-native wireframing and diagramming tool for product makers.

This repository is published for reference and searchability. It mirrors the
deployed site's source; it is not the day-to-day development repository, so
issues and pull requests may not be acted on.

## Rights

- The WireMagic name, logo and brand assets, product screenshots and videos,
  and all written site copy (including the Terms, Privacy, and Refund policy
  texts) are © Yibi AI LLC. All rights reserved. No license is granted to
  reuse them, and this repository does not grant any right to reproduce the
  site or present a derived site as WireMagic.
- You are welcome to read the code for reference.

## Structure

- `index.html`: home page.
- `pricing/`: public pricing and plan comparison page.
- `about/`, `contact/`, `privacy/`, `terms/`, `refund/`: static subpages.
- `download/`: desktop app download page.
- `purchase/`: checkout page for Stripe Checkout entry.
- `billing/success/`, `billing/cancel/`: Stripe Checkout return pages.
- `assets/`: shared CSS, JS, icons, and product media. `analytics.js`
  contains the bounded Amplitude Browser SDK boundary; the checked-in config
  keeps it disabled for local previews.
- `robots.txt`, `sitemap.xml`: search engine metadata.
- `_headers`: Cloudflare Pages response header rules.
- `scripts/`: sitemap generation, deploy artifact preparation, and tests.

## Local Preview

Open `index.html` directly in a browser, or serve the directory with any
static file server:

```sh
python3 -m http.server 4173
```

No build step is required.

Local source previews do not send analytics. Deployment artifacts enable
analytics only when an environment-specific Amplitude API key and immutable
site release are explicitly supplied.

## Checks

```sh
npm run check:js
npm test
```
