# Shajra — Landing page, v1

A responsive, dependency-free single-page landing website for the Shajra family-tree MVP. It uses the previously selected leaf logo, the orange/navy palette, and a working miniature family tree. All example family names and dates are fictional; no personal records from the existing demo are included.

## Open locally

Open `index.html` in a browser, or run:

```bash
python3 -m http.server 8080
```

from this folder and visit http://localhost:8080. No npm install, external fonts, CDN, backend, or build step is required.

## Deploy

On https://shajra.site this page is served to signed-out visitors at `/`, and signed-in members get the app. Publish changes with `deploy/publish-landing` (see `deploy/README.md`). The app links go to `/sign-in`, set by `appUrl` in `config.js` and by the HTML fallback hrefs.

All asset references are relative. A new top-level file also needs adding to `deploy/publish-landing` and the `@landing` matcher in `deploy/shared-proxy/familytree.caddy`.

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
