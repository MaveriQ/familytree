# Landing page on shajra.site: design

## Intent
Signed-out visitors to https://shajra.site/ see `shajra-landing/`. Signed-in members go straight to their tree at the same address.

Not goals: changing DNS or Clerk, moving the app, rewriting the landing page, new AWS resources.

## Approaches
Where the app lives:
- **Same address, chosen by sign-in state (picked).** No DNS or Clerk changes.
- App on app.shajra.site. Cleaner split, but changes DNS, Clerk, app settings and old links.

How the files are served:
- **Files on the VM, served by the shared Caddy (picked).** No new AWS resources or permissions.
- S3 copied to the VM. Publish without SSH, at the cost of a bucket, an IAM policy and a sync step.
- CloudFront + S3. CDN, but the whole hostname and the sign-in routing would have to move.

## Design
Routing, in the `shajra.site` block of `~/proxy/sites/familytree.caddy`:
- `/` without a cookie matching `__client_uat(_suffix)=<non-zero>` serves the landing `index.html`.
- `/styles.css`, `/app.js`, `/config.js` and `/assets/*` serve landing files.
- Everything else, including `/` when signed in, goes to the app as before.
- `/` stays `Cache-Control: private, no-store`. Landing assets use `no-cache`.

The cookie only chooses which page to show. The app still enforces all access.

Files: `index.html`, `styles.css`, `app.js`, `config.js` and `assets/` are copied to
`~/proxy/sites/shajra-landing/`. That folder is already mounted in Caddy, so Caddy needs only a
reload, not a restart that would interrupt the other sites.

Links: every "Open app" link (`config.js` and the HTML fallbacks) points to `/sign-in`.

In the repo (builder's call): a `deploy/publish-landing` script that copies the files, the live
Caddy site block for reference, and a short section in `deploy/README.md`.

Rollout: back up `familytree.caddy`, copy files, validate the new config, reload.
Rollback: restore the backup and reload.

## Checks
- `node shajra-landing/tests/smoke.test.cjs`
- Signed out: `/` is the landing page, assets load, `/sign-in` works.
- With a signed-in cookie: `/` is the app. Then a real sign-in and sign-out in a browser.
- The other sites on the VM still respond.

## Known limit
Sign-up is invite-only, so visitors without an invitation cannot get past `/sign-in`.
