# Shajra Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Signed-out visitors to https://shajra.site/ see the landing page; signed-in members get the app.

**Architecture:** The shared Caddy on `plus_aws` picks by Clerk cookie between static files in `~/proxy/sites/shajra-landing/` and `familytree:3000`.

**Tech Stack:** Caddy 2, bash, rsync, Node (existing smoke test), Docker (local routing test).

**Spec:** `docs/superpowers/specs/2026-12-23-shajra-landing-design.md`

## Global Constraints
- No DNS, Clerk, app code or AWS resource changes. No new dependencies.
- Reload Caddy; never restart or recreate it (it serves other sites).
- "Open app" links point to `/sign-in`.
- `/` is `Cache-Control: private, no-store`; landing assets are `no-cache`.
- Work on branch `shajra-landing-deploy`.

## Review Focus
- Clerk redirect back to `/?__clerk_handshake=…` while the cookie still reads signed out: must reach the app.
- Suffixed cookie `__client_uat_AbC-1=1700000000` among other cookies: app.
- Signed-out value `__client_uat=0`, or a look-alike name `x__client_uat=1`: landing.
- POST to `/` without the cookie: reaches the app, not a 405 from the file server.
- App paths (`/sign-in`, `/logo/logo.svg`, `/_next/static/x`): app, unchanged headers.

All five are cases in Task 2's routing test.

---

### Task 1: Point landing links at sign-in

**Files:**
- Modify: `shajra-landing/config.js`, `shajra-landing/index.html`, `shajra-landing/README.md` (Deploy section)
- Test: `shajra-landing/tests/smoke.test.cjs`

- [ ] **Step 1: Add failing assertions** (before the final `console.log`)

```js
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
assert.match(read('config.js'),/appUrl:\s*'\/sign-in'/);
assert.ok(!read('index.html').includes('href="https://shajra.site/"'));
```

- [ ] **Step 2:** `node shajra-landing/tests/smoke.test.cjs` fails on the `appUrl` assertion.
- [ ] **Step 3:** Set `appUrl: '/sign-in'`, replace every `href="https://shajra.site/"` with `href="/sign-in"`, and update the README's Deploy section to say so.
- [ ] **Step 4:** The test prints `PASS`.
- [ ] **Step 5:** Commit: `fix: send landing page app links to sign-in`

### Task 2: Caddy site, routing test and publish script

**Files:**
- Create: `deploy/shared-proxy/familytree.caddy`, `deploy/shared-proxy/test-routing.sh`, `deploy/publish-landing`
- Modify: `deploy/README.md` (new section "Shared proxy and landing page": publish, apply, roll back)

**Interfaces:**
- Produces: `deploy/publish-landing [ssh-host]` (default `plus_aws`) and the site file Task 3 installs.

- [ ] **Step 1: Write `test-routing.sh`.** It runs `caddy:2` in Docker on the site file, with `shajra.site {` rewritten to `:8080 {`, an empty `(common)` snippet, `familytree:3000` rewritten to `localhost:3000`, a `:3000 { respond "APP" }` block, and `shajra-landing/` mounted at `/etc/caddy/sites/shajra-landing`. It exits non-zero on the first mismatch. Cases:

| Request | Cookie | Expect |
|---|---|---|
| GET `/` | none | landing, `private, no-store` |
| GET `/` | `__client_uat=0` | landing |
| GET `/` | `x__client_uat=1` | landing |
| GET `/` | `__client_uat=1700000000` | APP |
| GET `/` | `a=b; __client_uat_AbC-1=1700000000` | APP |
| GET `/?__clerk_handshake=t` | none | APP |
| POST `/` | none | APP |
| GET `/styles.css`, `/app.js`, `/config.js`, `/assets/brand/leaves/logo.svg` | none | 200, not APP, `no-cache` |
| GET `/sign-in`, `/logo/logo.svg` | none | APP, `private, no-store` |
| GET `/_next/static/x` | none | APP, no `Cache-Control` |

- [ ] **Step 2:** `bash deploy/shared-proxy/test-routing.sh` fails (site file missing).
- [ ] **Step 3: Write `familytree.caddy`.** Keep `import common` and `max_size 56MiB`. Three mutually exclusive `handle` blocks:

```caddy
	@signedout {
		method GET HEAD
		path /
		not header_regexp Cookie `(^|;\s*)__client_uat(_[A-Za-z0-9_-]+)?=[1-9]`
		not vars_regexp {query} __clerk_
	}
	@landing path /styles.css /app.js /config.js /assets/*
```

`@signedout` rewrites to `/index.html` and, like `@landing`, serves from `/etc/caddy/sites/shajra-landing`. The last `handle` is today's `@private` header rule and `reverse_proxy familytree:3000`.

- [ ] **Step 4:** The routing test passes every case.
- [ ] **Step 5: Write `publish-landing`** (executable): `rsync -a --delete --delete-excluded` of `index.html`, `styles.css`, `app.js`, `config.js`, `assets/` only, to `<host>:proxy/sites/shajra-landing/`. Run the smoke test first and stop if it fails.
- [ ] **Step 6:** `bash -n deploy/publish-landing` is silent. Add the README section.
- [ ] **Step 7:** Commit: `feat: serve the landing page to signed-out visitors`

### Task 3: Roll out on plus_aws

- [ ] **Step 1:** Compare the live `~/proxy/sites/familytree.caddy` with the original in Step 3's description (`import common`, `@private`, `max_size 56MiB`, `reverse_proxy familytree:3000`). Stop if it has anything else.
- [ ] **Step 2:** Record the status codes of the other sites named in `~/proxy/sites/*.caddy`.
- [ ] **Step 3:** `deploy/publish-landing`
- [ ] **Step 4:** Back up to `~/proxy/sites/familytree.caddy.bak-2026-12-23`, then copy the new site file in.
- [ ] **Step 5:** In `~/proxy`: `docker compose exec -T caddy caddy validate --config /etc/caddy/Caddyfile`. On failure restore the backup and stop. On success run the same with `reload` in place of `validate`.
- [ ] **Step 6:** Run the routing table's GET cases against `https://shajra.site` with `curl` (signed-in cases show the app's sign-in or tree page, not the landing page). Recheck Step 2's codes. On any mismatch restore the backup and reload.
- [ ] **Step 7:** Ask Haris to sign in and out in a real browser: tree after sign-in, landing after sign-out.
