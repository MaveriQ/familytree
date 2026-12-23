# Invite Linked to a Person Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An owner links an invitation to a person in the tree; the invitee joins with that person as Home Person.

**Architecture:** `members.home_person` is the only store of Home Person. The invite action writes it, the tree page reads it into `TreeView`, and Settings writes it through a new server action.

**Tech Stack:** Next.js 16 (read `node_modules/next/dist/docs/` on server actions first), React 19, Kysely/PostgreSQL, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-invite-home-person-design.md`

## Global Constraints
- `members.home_person text null`; a value naming no current person is ignored.
- Members change only their own Home Person. Only the owner sets one through an invitation.
- Database access only in `src/server/dal` (lint-enforced).
- Invitations without a person still send.
- Status marks: green check for a picked record; red cross with the text "Not in the tree" for no matches. Never colour alone.
- No new dependencies. Work on branch `invite-home-person`.

## Review Focus
- The picked person is removed or merged between picking and sending: refused, no email sent.
- A slow earlier search answers after a later one: the mark reflects the current text only.
- The search fails: no cross and no check, "Search is unavailable. Try again."
- A stale browser value must not overwrite or resurrect a server value, including after "Clear selection".
- A view-only invitee linked to a living person: tree centres on them and shows nothing more than a viewer may see.

---

### Task 1: Column and invitation link

**Files:**
- Create: `src/db/migrations/0006_home_person.ts`, `tests/db/home-person.test.ts`
- Modify: `src/db/migrations/index.ts`, `src/db/schema.ts`, `src/server/dal/members.ts`, `src/app/members/actions.ts`

**Interfaces:**
- Produces: `members.home_person: Opt<string | null>`; `Invite.person?: string`; `invite(name, email, role, person?: string)`.

- [ ] **Step 1: Write failing tests** on `seeded('sample.ged')`, with the fake `InviteSender` shape from `tests/db/members.test.ts`:
  - "an invitation keeps its person": `inviteMember(..., {person:'I1'})` gives `memberRow.home_person === 'I1'`.
  - "without a person": `home_person === null`.
  - "an unknown or removed person is refused before any email": `'I999'`, and `I1` with `deleted_at` set, reject with `'That person is no longer in the tree. Pick them again.'`; `sent` is `[]`.
  - "send again and join keep the link": after `resendInvitation` then `acceptInvitation`, still `'I1'`.
- [ ] **Step 2:** `npx vitest run tests/db/home-person.test.ts` fails.
- [ ] **Step 3:** Add the migration and schema field. In `inviteMember`, check the person before `sender.send` and again in the `withAction` `check`; insert `home_person`.
- [ ] **Step 4:** `npm test` passes, including the upgrade and rehearsal tests.
- [ ] **Step 5:** Commit `feat: let an invitation name a person in the tree`.

### Task 2: Home Person on the server

**Files:**
- Create: `src/server/dal/home.ts`, `src/app/settings/actions.ts`, `src/ui/useBrowserHomePerson.ts`
- Modify: `src/server/dal/tree.ts`, `src/server/dal/merge.ts`, `src/app/page.tsx`, `src/app/settings/page.tsx`, `src/ui/TreeApp.tsx`, `src/ui/SettingsForm.tsx`, `src/ui/tree-preferences.ts`, `tests/server/entry-points.test.ts`, `tests/e2e/settings-helpers.ts`, `tests/e2e/shared-browser.spec.ts`, `tests/e2e/reset.ts` (if needed, so a saved value doesn't leak between tests)
- Test: `tests/db/home-person.test.ts`

**Interfaces:**
- Produces: `setHomePerson(d, member, personId: string | null): Promise<void>` (under `withMemberLock`, no history entry, no revision change); action `saveHomePerson(personId: string | null)`; `TreeView.homePerson: string | null`; `useBrowserHomePerson(storeKey, homePerson, ids)`.

- [ ] **Step 1: Failing tests:**
  - set then `readTreeFor(d, editor).homePerson === 'I1'`; set `null` reads `null`.
  - another member's row is unchanged; `revision` is unchanged; action count is unchanged.
  - unknown id is refused; a saved person later deleted reads `null` while the column keeps the id.
  - `mergePerson(survivor 'I1', source)` moves a member's `home_person` from source to `'I1'`.
  - `saveHomePerson` added to `ENTRY_POINTS` (signed out and stranger are refused).
- [ ] **Step 2:** Run them; they fail.
- [ ] **Step 3:** Implement. `homePerson` is filtered by the ids in the member's visible data. The hook runs once: if the server has none and the browser's `familytree.me.<storeKey>` names a known person, save it; in every case remove the browser key once the server holds a value; then `router.refresh()`. `TreeApp` uses the server value as `me`, and gives `TreeCanvas` `homePerson={me ?? start}` so the home icon works with nothing set; `PersonPanel` still gets `me`. An e2e test pins this: with nothing set the icon is enabled, goes to the starting person, and no "your ..." wording appears. Settings calls the action, then `router.refresh()`, and its text becomes "Your Home Person is saved to your account. The default view is saved in this browser."
- [ ] **Step 4:** Update the e2e helpers; add to `shared-browser.spec.ts`: "a choice saved in the browser moves to the account, and Clear stays cleared". `npm test` and `npx playwright test` pass.
- [ ] **Step 5:** Commit `feat: keep Home Person on the server`.

### Task 3: Live check on the invite form

**Files:**
- Create: `src/ui/InviteeName.tsx`
- Modify: `src/ui/MembersPanel.tsx`, `src/app/globals.css`
- Test: `tests/e2e/invite-person.spec.ts`

**Interfaces:**
- Consumes: `searchPeople(query)`, `invite(name, email, role, person?)`.
- Produces: `InviteeName({ name, person, onChange }: { name: string; person: string | null; onChange(name: string, person: string | null): void })`.

- [ ] **Step 1: Failing browser tests** (follow the invite and join steps in `tests/e2e/access.spec.ts`):
  - a unique full name shows a check (`role="img"`, name "In the tree").
  - nonsense shows "Not in the tree"; "Send invitation" stays enabled.
  - a partial name shared by several shows neither mark and "Pick the right person", lists matches with parents and partners; picking one fills the name and shows the check.
  - editing the name removes the check.
  - an invited, joining account lands with that person's heading shown and "Home Person" enabled.
- [ ] **Step 2:** Run; they fail.
- [ ] **Step 3:** Implement with the same debounce (180 ms) and request-sequence guard as `PersonSearch`. Auto-pick when `more` is false and exactly one result's name equals the typed text, ignoring case and outer spaces. Label stays "Name".
- [ ] **Step 4:** `npm test`, `npx playwright test`, `npx tsc --noEmit`, `npm run lint` pass. Look at a screenshot at 1400 and 390 wide.
- [ ] **Step 5:** Commit `feat: check the invitee against the tree as you type`.

### Task 4: Release (only if Haris asked for it)

- [ ] **Step 1:** Merge to `main`, push.
- [ ] **Step 2:** On `plus_aws` in `~/git/familytree`: run `deploy/backup` with `FAMILY_BACKUP_FORCE=1`, as the systemd unit does. Stop if it fails.
- [ ] **Step 3:** `git pull --ff-only`, save `.env`, set `RELEASE_COMMIT`, `deploy/build-release`.
- [ ] **Step 4:** `deploy/production -f compose.web.yaml run --rm --no-deps app npm run db:migrate`, then `up -d --no-deps app`.
- [ ] **Step 5:** Confirm the container is up, `/` and `/sign-in` answer 200, and the logs are clean. To roll back, restore `.env` and `up -d` again; the column can stay.
