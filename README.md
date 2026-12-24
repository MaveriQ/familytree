# Family tree viewer

A private family tree web app. It opens a GEDCOM file and shows the family around one person, or the whole tree, with relationship labels such as "first cousins" and "your mother's sister". Invited members sign in to browse; editors add to the tree, and the owner approves changes to what others have entered. See [Roles](#roles) and [Owner approvals](#owner-approvals).

`npm run dev` and `npm start` listen on loopback only (`localhost`, this computer). To put the app on a server, follow [Production](#production), which adds HTTPS and off-site backups. Do not expose these commands directly.

## Start it with your own file

The tree lives in PostgreSQL, which runs in Docker from this folder (see Database below).

```sh
npm install
npm run db:up                                   # start PostgreSQL
npm run db:migrate                              # create the tables
npm run db:import -- /path/to/your-tree.ged     # only into an empty tree; add --married yes to record a marriage for every couple that has none
npm run build
npm start
```

Then open <http://localhost:3000>. Optional: `FAMILY_START=I35` opens on that person (the id from the file) instead of the first person in the tree. To add more files later, use the Import page, which asks before it merges anyone.

Nobody can see anything until they sign in and have been invited: see Sign-in below.

Open **Settings** from the account menu to choose your default tree view or set, change, or clear **Home Person**. Home Person is saved to your account; the default view is saved in this browser.

For development, use `npm run dev` in place of the build and start steps.

## Sign-in

Sign-in uses Clerk. Until it is set up the app shows "Sign-in is not set up" and no family data.

1. Create a free Clerk **development** instance. Switch on sign-in by email code and by Google, and set sign-up to **Restricted**, so only people you invite can make an account.
2. Copy `.env.example` to `.env.local` and fill in the two keys (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`) and `FAMILY_APP_URL`. Keys go only in `.env.local`, which is not committed.
3. Make yourself the owner, **in this order**:
   1. In the Clerk dashboard, invite your own address (or create your account) with exactly the address you will use. Restricted sign-up lets in only people invited or created in Clerk, so skipping this locks you out. Check the address before sending: Clerk emails whatever you invite, and a typo would email a stranger.
   2. Run `npm run owner:claim -- --email <you> --name "<your name>"`. Without `--confirm` it only says what it would do. Then run it again with `--confirm`.
   3. Open the app, sign in, and choose "Join the family tree".
4. If you mistyped the address, or 14 days passed, run step 3.2 again with the right address. This works only until the claim has been accepted.
5. If the owner's account is lost and there is no other owner: `npm run owner:claim -- --relink --email <address> --name "<name>" --confirm`.
6. From then on, the owner invites people from the Members page. An invitation lasts 14 days and can be sent again or cancelled.
7. **Before inviting any relative,** do the hand-run walkthrough with a real Clerk development instance: `docs/superpowers/plans/2026-12-17-plan-3-sign-in-and-access.md`, Task 14. Record the results in `docs/superpowers/reviews/plan3-clerk-walkthrough.md`.

`FAMILY_ACT_AS` no longer exists. Setting it stops the app with a message.

The browser tests sign in with a test-only cookie. The server accepts it only when `FAMILY_TEST_SIGN_IN=1`, no Clerk keys are set, the database is `familytree_e2e` or a throwaway test database, and the user id starts with `test-`. Automated tests never contact Clerk.

### Trying the upgrade on a copy

`bash scripts/rehearse-upgrade.sh` copies a database (default `familytree`, read-only), upgrades the copy, makes a pretend owner claim on it, and checks that history, the tree and imports are unchanged. It drops the copy at the end, and never drops a database it did not create. Your own database is not migrated by it. To upgrade your own, run `npm run db:migrate` yourself.

## Tests

```sh
npm test            # unit tests (Vitest)
npm run typecheck
npm run lint
npm run e2e         # browser tests (Playwright)
```

The browser tests use their own database, `familytree_e2e` (created for you, then emptied and refilled before each run; it refuses to touch any other). Start PostgreSQL first. They need Chromium: run `npx playwright install chromium` once. If you already have a Chromium installed, set `PLAYWRIGHT_CHROMIUM_PATH` to its executable instead.

`tests/real-data.test.ts` also checks your real files when they are available. It looks in `../data` (or the folder in `FAMILY_DATA_DIR`) for an `expected.json` and is skipped if there isn't one. Nothing from that folder is ever committed.

## Building while a server is running

Stop a running server before `npm run build`, or it will keep serving files that no longer exist. `npm run e2e` builds into `.next-e2e`, so it is safe to run alongside your own server.

## Database

```sh
npm run db:up        # PostgreSQL 16 in Docker, on 127.0.0.1:5433
npm run db:migrate
```

Copy `.env.example` to `.env.local`. The data lives in `app/.data/postgres`, which is not committed. Tests make their own throwaway databases and need `db:up` first.

## Trying an import without touching your own tree

Make a throwaway database, point the commands at it for one terminal only, and drop it afterwards:

```sh
docker compose exec -T db psql -U familytree -d postgres -c 'create database familytree_try'
export DATABASE_URL=postgres://familytree:familytree@127.0.0.1:5433/familytree_try
npm run db:migrate
npm run db:import -- tests/fixtures/sample.ged
npm run build && npm start        # then open the Import page and choose tests/fixtures/death.ged
# when finished: stop the app, close that terminal, and
docker compose exec -T db psql -U familytree -d postgres -c 'drop database familytree_try with (force)'
```

`death.ged` has a death and burial for two people who are not yet recorded as deceased (a question with no default), a couple with no marriage recorded, a couple recorded as never married, and one differently spelled name. To see what a view-only member sees, invite a second address of your own as view-only and sign in with it.

## Not yet

- Photos, zip and `.gdz` files (Plan 5).
- Two layout cases in the whole-tree view are still expected to fail (`test.fails` in the layout tests).
- Character set ANSEL is refused with a message; UTF-8, UTF-16 with a byte order mark, ASCII and ANSI are read.

## Plan 4 editor

After switching to Plan 4, run `npm run db:migrate` from `app/` against the database your local app uses. This adds undo tracking and save receipts before you start editing.

Use **Find a person** on any signed-in screen. Selecting a result opens that person in the tree. Editors can open **Details and facts** or **Add relative**. Right-click a person or a relationship on the tree to see actions for that target. The selected person's **More actions** button works on touch screens, and Shift+F10 opens actions on a focused person card.

Open **More actions** (⋯) in the person panel to review a deletion or merge. Editors can choose **Delete…** to review the affected family links before confirming. Owners can choose **Merge…** to compare two people and choose who stays. The current merge supports compatible records. Use **History** to compare older field edits and choose whether to restore a conflicting value. The review keeps independent later edits and lists later authors. It can also reverse the latest supported add, unlink, delete, import or merge. When a later change may depend on a structural edit, the review leaves the structure in place.

Open **Family links** to correct an existing child’s parent relationship. When adding a child, choose the family or leave the other parent unknown. Adoption and fostering can coexist with the original birth family. Editors working on the same person can save independent changes and compare conflicting values before choosing what to keep.

## Roles

| Role | Can |
|---|---|
| Viewer | Browse the tree. Living people show limited details. |
| Editor | Also add relatives and facts, edit, delete, undo, see History and Living people. Some changes wait for the owner: see below. |
| Owner | Everything, without approval. Only the owner can import, export, merge, manage members and approve. |

## Owner approvals

The rule: **changing what is already entered needs the owner's approval, unless the editor is the one who entered it.** Adding to someone another member added needs approval too.

| What an editor does | Approval? |
|---|---|
| Adds a new relative | No |
| Adds a fact or source citation to a person they added | No |
| Changes or removes something they added, even with several facts of one kind | No |
| Deletes a person they added | No |
| Adds a fact to someone another member added | **Yes** |
| Changes or removes something another member entered, including on the editor's own person | **Yes** |
| Adds a marriage or other couple fact where another member added either partner | **Yes** |
| Links two people already in the tree, when they added everyone in that family | No |
| Links people already in the tree where another member added anyone in that family | **Yes** |

Ownership of information:

- You own what you **add**. It stops being yours when someone else rewrites it.
- Having a correction to someone else's value approved does not make you its owner: changing it again needs approval.
- Imported information belongs to the member who imported it.
- Authorship is recorded from the time approvals were enabled; anything older counts as the owner's. Where a person already had two facts of one kind before whole entries were tracked, changing either may ask for approval.

While a proposal waits, the tree keeps showing the approved values. The owner decides under **History → Pending approvals**; the editor follows it under **History → My submissions**, and can attach a note for the owner when saving. If the proposed field changes in the meantime, the proposal goes stale and the editor submits a fresh one.

The rule lives in `isOwnChange` (`src/server/dal/contributions.ts`), and `tests/db/approvals.test.ts` covers it.

## Editor tour

On first sign-in an editor gets a five-stop walkthrough of the tree page: their Home Person, adding relatives, adding facts, approvals, and setting a password. Owners and viewers do not see it.

- **Skip** or Esc ends it and says where to find it again. Skip and Finish both record it as seen on the account; closing the browser midway shows it again next time.
- Editors can replay it with **Settings → Show the tour again**.
- The wording is in `src/ui/tour/steps.ts`.
- The last stop tells editors to set a password, so passwords must be switched on in Clerk, in the production instance as well as the development one.

After upgrading, run `npm run db:migrate`.

## Production

The [production runbook](deploy/README.md) covers deployment, cutover, backup, and recovery.
