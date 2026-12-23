# Production deployment

## Host and credentials

Use the existing Linux server with Docker Engine, Docker Compose v2, Git, Restic, Python 3, curl, systemd and a DNS name you control. Keep the checkout at `/opt/familytree` with access limited to the operators. Copy [env.example](env.example) to `.env`, set mode 0600 and fill in the deployment inputs. Use `FAMILY_ENV_FILE` to select another protected file. Keep recovery copies of the Restic password and S3 credentials in the password manager. A restore requires both, plus the repository location and matching release image or source. Protect the Docker socket and host accounts as root access.

Set `FAMILY_HOSTNAME` to the DNS name and `FAMILY_APP_URL` to its canonical HTTPS origin without a trailing slash. Use a dedicated production Clerk instance and live key pair. Verify the Clerk DNS records, select **Invite-only** on the Access mode page, enable email verification codes, and configure your production Google OAuth consent screen and the exact callback URI shown by Clerk. Provision the verified owner email from `FAMILY_OWNER_EMAIL` in Clerk. If using a Clerk invitation for the owner, create it through the Backend API with `redirectUrl` set to the public site's `/sign-up`. App-generated invitations already use that URL. [Clerk production setup](https://clerk.com/docs/guides/development/deployment/production) · [Clerk restricted signup](https://clerk.com/docs/guides/secure/restricting-access) · [Google OAuth setup](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google) · [Clerk invitations](https://clerk.com/docs/guides/users/inviting)

Point DNS at the approved host and check IPv4 and any published IPv6 addresses. Choose one ingress option.

- When ports 80 and 443 are available, use `deploy/production -f compose.caddy.yaml up -d`. Caddy manages redirects and certificate renewal and stores its certificates in its persistent volume.
- When a reverse proxy already serves 80 and 443, use `deploy/production -f compose.loopback.yaml up -d` and add a virtual host pointing to `127.0.0.1:${FAMILY_LOOPBACK_PORT}`. Use [the Nginx example](nginx.conf.example) with your hostname, certificate paths and port, or configure equivalent handling in your proxy. Keep automatic TLS renewal and disable shared caching on dynamic routes. Keep the request limit at 56 MiB so a 50 MiB file plus multipart headers reaches Next.js. Keep the app and PostgreSQL inaccessible on public addresses. [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting) · [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)

Use the same Compose overlay for subsequent deployments and commands that manage ingress. Plain `deploy/production` can run database commands against the same project. Set `POSTGRES_PASSWORD` to a generated hex password and `DATABASE_URL` to `postgresql://familytree:<same-password>@db:5432/familytree`. PostgreSQL applies its bootstrap password only to a fresh volume. Rehearsal and restore drill environments require separate Compose projects, volumes, credentials, and ingress.

## Shared proxy and landing page

On `plus_aws`, shajra.site is served by the shared Caddy in `~/proxy`, not by `compose.caddy.yaml`. [shared-proxy/familytree.caddy](shared-proxy/familytree.caddy) is the copy of its site file, `~/proxy/sites/familytree.caddy`. Signed-out visitors to `/` get `shajra-landing/`. Everything else goes to the app.

- **Publish page changes:** run `deploy/publish-landing`. No reload is needed.
- **Change routing:** run `bash deploy/shared-proxy/test-routing.sh`, back up the live site file, copy the new one over it, then in `~/proxy` run `docker compose exec -T caddy caddy validate --config /etc/caddy/Caddyfile`, and the same with `reload`. Do not restart Caddy: it serves other sites.
- **Roll back:** copy the backup over the site file, validate and reload.

## Build and rehearse

1. Set `RELEASE_COMMIT` to the full Git commit and run `deploy/build-release`. The Docker context comes from that commit. The build receives the Clerk publishable key. Supply the secret at runtime through `.env`. Preserve the exact image privately for recovery alongside the Git revision. A rebuild also needs the original Clerk publishable key.
2. With a separate hostname, isolated Clerk instance configured for that hostname, and a fresh database, start `deploy/production up -d --wait db`. Run `deploy/production run --rm --no-deps app npm run db:migrate`. Load a synthetic GEDCOM with the import CLI or through the web UI, then start the app with the chosen proxy. For a CLI seed, mount a synthetic fixture read-only and use `npm run db:import -- /path/in/container/sample.ged`.
3. From a network outside the server, check HTTP redirects, publicly trusted TLS, the Focus and Whole tree views, and closed PostgreSQL and app ports. Check authenticated document and export responses for private or no-store cache headers, including through any CDN. Exercise email-code and Google sign-in, an uninvited account, a viewer’s limited tree and denied export, an editor’s denied export, an owner’s export without living people, and immediate access loss after removing a test member.
4. Rehearse a synthetic GEDCOM import, its byte-identical original export, and a near-limit multipart file. Check that an oversized upload is refused. On mobile and desktop use an editor account to find a person, add a sibling, edit a fact, and undo a supported change.

## Cutover

Keep public ingress closed or in maintenance until verification and owner setup are ready. Schedule a short pause with everyone who can write to the source. Stop the local app and CLI writers. Leave PostgreSQL available. On the source checkout, create a protected working directory (substitute its absolute path for `$cutover`). Run these commands with `umask 077`.

```sh
docker compose exec -T db pg_dump -U familytree -d familytree -Fc --no-owner --no-acl > "$cutover/tree.dump"
docker compose exec -T db psql -XqAt -U familytree -d familytree < deploy/verify-tree.sql > "$cutover/source.fingerprint"
(cd "$cutover" && sha256sum tree.dump > SHA256SUMS)
```

Transfer the three files with SSH to a protected directory on `FAMILY_SSH_HOST`. Start only the production DB with `deploy/production up -d --wait db` and verify its target database is fresh and empty (`psql -c '\dt'`). Use a newly created database for every attempt. Keep the source as a fallback.

```sh
(cd "$cutover" && sha256sum -c SHA256SUMS)
deploy/production exec -T db pg_restore -U familytree -d familytree \
  --single-transaction --exit-on-error --no-owner --no-acl < "$cutover/tree.dump"
deploy/production exec -T db psql -XqAt -U familytree -d familytree < deploy/verify-tree.sql > "$cutover/production.fingerprint"
cmp "$cutover/source.fingerprint" "$cutover/production.fingerprint"
deploy/production run --rm --no-deps app npm run db:migrate
```

The fingerprints cover table counts and content, including relationships, facts, action history, membership and actual SHA-256 checks of all stored GEDCOM bytes. Preserve the fingerprints with restricted access. After migration, confirm that the tree and historical data still match and inspect any migration-specific changes. [PostgreSQL dump](https://www.postgresql.org/docs/16/app-pgdump.html) · [PostgreSQL restore](https://www.postgresql.org/docs/16/app-pgrestore.html)

After provisioning the verified owner in production Clerk, source the protected `.env` in the operator shell and run the audited relink through the release:

```sh
deploy/production run --rm --no-deps app npm run owner:claim -- \
  --relink --email "$FAMILY_OWNER_EMAIL" --name "$FAMILY_OWNER_NAME" --confirm
```

Review members and pending invitations before opening ingress. The matching verified owner should sign in and join within 14 days. Verify Members opens, the old actions still show their original attribution, and a downloaded original matches its checksum. Repeat the privacy and editor checks from the rehearsal. Once production writes begin, reconcile those writes before returning to the source. Keep the paused local database available through acceptance. Restrict or remove temporary dump copies according to the operator's retention decision.

## Nightly backups

Provision a dedicated private S3-compatible repository and scoped credentials. Set `RESTIC_REPOSITORY` to `s3:https://endpoint/bucket/prefix` and create the protected Restic password file. Export the repository and credentials in a protected operator shell and run `restic init` once for a new repository. Configure an external Healthchecks-compatible monitor for a 24-hour period and two-hour grace, with notifications to Haris. Put its ping URL in `BACKUP_HEARTBEAT_URL`. The off-host monitor covers a failed timer and a server outage. [Restic S3 setup](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html) · [Restic retention](https://restic.readthedocs.io/en/stable/060_forget.html)

Install the three [systemd units](systemd/) in `/etc/systemd/system/`. Run `systemctl daemon-reload`, `systemctl enable --now familytree-backup.timer` and `systemctl start familytree-backup.service`. Verify the journal, snapshot ID and successful monitor ping. Use `systemctl start familytree-backup-alert.service` to test failure delivery to Haris. Also test the monitor's missing-heartbeat rule using a separate test check with a short grace period. The backup service records the running or paused app's image revision and the dump's migration level, checks the repository, and retains 14 daily, eight weekly and 12 monthly snapshots.

The nightly run compares the current database fingerprint with the latest off-site snapshot for this host. If they match, it skips the dump, upload, and retention pruning, checks the repository, and sends the usual success heartbeat. The first run after upgrading takes a snapshot to establish the baseline. If the tree changes during a dump, the snapshot is still uploaded and the next run establishes the baseline. Run the backup script with `FAMILY_BACKUP_FORCE=1` when an upgrade requires a fresh snapshot regardless of changes.

## Recovery drill

1. Start the clock at the start of recovery. On a clean Linux environment with isolated ingress, authenticate to the off-site repository and select an actual snapshot ID using `restic snapshots --host "$RESTIC_HOST" --tag familytree`. Run `restic restore <snapshot-id> --verify --target /path/to/protected/restore`. Locate `metadata.txt` and `tree.dump` in the restore directory, verify `sha256sum -c SHA256SUMS` beside them and compare the digest with `dump_sha256` in the metadata.
2. Use the recorded commit to load or build the matching release. Set up an empty PostgreSQL 16 database and restore using the cutover command. Run `verify-tree.sql` to verify the restored data and every original GEDCOM's actual bytes. Check the migration level against the metadata. Compare a known fingerprint when available. Start the matching app with private ingress. Keep outbound Clerk access to the live instance and invitation delivery isolated from the drill. Use an isolated Clerk instance and rebuild the same commit with its publishable key if testing authenticated browser flows.
3. Verify people, families, both views, actions, membership status and original downloads. Record the snapshot ID, snapshot age at recovery start, recovery duration, verification results and alert tests. Keep family data out of the record. Pilot targets are 24 hours of recoverable data loss and four hours to restore service.

## Upgrade and rollback

Schedule maintenance around the nightly backup or stop its timer and wait for any active backup to finish. Pause writers and take a verified off-site backup before changing the deployed image or schema. Record the snapshot ID, confirm `restic check` succeeds, and verify the dump checksum from a retrieved copy. Build the new commit, run its explicit migration command once while ingress is closed, then recreate the app with the chosen overlay and run acceptance checks. Restart the timer after maintenance.

If the schema is compatible with the prior image, set `RELEASE_COMMIT` back to that image and recreate the app with the same overlay. Otherwise preserve the failed database and its audit history, restore into a fresh database, and start the snapshot's image in isolation. Account for all writes since the snapshot before reopening. Use the current Clerk records and the latest membership and invitation audit history to reconcile access, particularly revoked invitations, removed members, role changes, and owner relinks. Apply corrections through audited app workflows under private ingress and recheck denied access before restoring public traffic.

## Pilot sign-off

Record the production hostname and revision, cutover comparison, both sign-in methods, privacy and editor checks, the off-site restore record, alert delivery and credential retrieval. Have Haris approve recipient addresses and roles after those checks pass. Haris sends one editor and one viewer invitation, with an optional third editor. Explain the current merge-conflict handling and undo limits after later relationship edits. Record the two or three relatives' feedback before expanding access. When photos ship, extend the snapshot and restore drill to include photo files and verify every restored file against its database link.
