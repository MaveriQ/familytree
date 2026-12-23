# Shajra — Landing page, v1

A responsive, dependency-free single-page landing website for the Shajra family-tree MVP. It uses the previously selected leaf logo, the orange/navy palette, and a working miniature family tree. All example family names and dates are fictional; no personal records from the existing demo are included.

## Open locally

Open `index.html` in a browser, or run:

```bash
python3 -m http.server 8080
```

from this folder and visit http://localhost:8080. No npm install, external fonts, CDN, backend, or build step is required.

## Deploy

Deploy the folder contents to any static web host. All page and asset references are relative, and navigation uses section anchors. Change the `appUrl` value in `config.js` to the actual product entry URL, e.g. `/app` or `https://app.shajra.site/`. The current default points at the existing demo (`https://shajra.site/`). If the landing replaces the root of that URL, update the destination first to avoid a self-link. The HTML fallback hrefs can also be updated for visitors with JavaScript disabled.

## What is included

- `index.html` — public landing page, sections, FAQ, and links.
- `styles.css` — responsive visual design and sample tree styling.
- `app.js` — fictional sample family, relationship panel, search, branch/whole tree toggle, zoom/fit, and mobile navigation.
- `config.js` — product entry URL.
- `assets/brand/leaves/` — original preferred logo and favicon variants.
- `assets/brand/family/` — original alternative family logo and favicon variants. To switch to it, replace all `assets/brand/leaves/` references in HTML and CSS with `assets/brand/family/`.

## Scope

This is a marketing SPA and interactive, read-only browser demo, not the underlying family tree application. Account creation, tree editing, storage, permissions, import/export, and authentication remain functions of the product. No analytics, cookies, data upload, or waitlist form has been added. Marketing copy does not make unverified legal, privacy, pricing, or security promises.

Before public release, confirm the official product wording, launch URL, onboarding/account access, supported import/export formats, and privacy/terms links. The included logo options are not a trademark clearance.

## Checks

Run `node tests/smoke.test.cjs` to exercise the JavaScript behavior using a minimal DOM model. This checks sample tree rendering, view switches, person selection, search, zoom, navigation and the app URL. For production release, also check the site in real desktop and mobile browsers.
