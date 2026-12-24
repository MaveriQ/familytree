# Editor First Sign-in Tour Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a new editor, once, a five-stop spotlight tour of the tree page.

**Architecture:** A nullable `members.tour_seen_at` column decides whether the tree page starts the tour. Stop content and card placement are pure functions; one client component draws a modal `<dialog>` with a moving spotlight; `TreeApp` opens the right tab before each stop.

**Tech Stack:** Next 16.5.3, React 19, Kysely/PostgreSQL, Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-24-editor-tour-design.md`

## Global Constraints

- Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code (`AGENTS.md`).
- No new dependency.
- Only `role === 'editor'` sees the tour or the replay button.
- Marking the tour seen writes no history entry and does not change the member's `revision`.
- Always skippable. Esc means Skip. No motion under `prefers-reduced-motion: reduce`.
- Database tests and browser tests need `npm run db:up`.
- Work on a branch `editor-tour`, not `main`. Commit the spec and this plan first.

## Review Focus

1. A stop's target never appears (details fail to load): the card shows centred and Next, Back and Skip still work. (Task 3)
2. Phone screen: the card stays fully on screen for every stop. (Tasks 2, 3)
3. Saving "seen" fails: the tour still closes, and shows again next visit. (Task 3)
4. Editor arrives at `/?person=…` for someone else: stop 1 still points at their Home Person. (Task 3)
5. Window resized or phone rotated mid-tour: the spotlight follows its target. (Task 3)

---

### Task 1: Remember who has seen the tour

**Files:**
- Create: `src/db/migrations/0008_tour.ts`, `src/server/dal/tour.ts`, `tests/db/tour.test.ts`
- Modify: `src/db/migrations/index.ts`, `src/db/schema.ts`, `src/server/dal/tree.ts` (`TreeView`, `readTreeFor`), `src/app/settings/actions.ts`, `tests/server/entry-points.test.ts`, `tests/e2e/reset.ts`

**Interfaces:**
- Produces: `TreeView.showTour: boolean` (true only for an editor whose `tour_seen_at` is null); `setTourSeen(d: Kysely<Database>, member: Member, seen: boolean): Promise<void>`; server action `saveTourSeen(seen: boolean): Promise<{ ok: true } | { error: string }>`.

- [ ] **Step 1: Write the failing tests** in `tests/db/tour.test.ts`, seeded like `home-person.test.ts`:

```ts
test('only an editor who has not seen the tour is shown it', async () => {
  expect((await readTreeFor(d, editor))!.showTour).toBe(true);
  expect((await readTreeFor(d, owner))!.showTour).toBe(false);
  expect((await readTreeFor(d, viewer))!.showTour).toBe(false);
});
test('seen and replay change no history and no revision', async () => {
  const before = await actions(), was = await memberRow(d, 'local-editor');
  await setTourSeen(d, editor, true);
  expect((await readTreeFor(d, editor))!.showTour).toBe(false);
  await setTourSeen(d, editor, false);
  expect((await readTreeFor(d, editor))!.showTour).toBe(true);
  expect((await memberRow(d, 'local-editor')).revision).toBe(was.revision);
  expect(await actions()).toBe(before);
});
test('owner and viewer cannot set it', async () => {
  await expect(setTourSeen(d, owner, true)).rejects.toThrow(Forbidden);
  await expect(setTourSeen(d, viewer, true)).rejects.toThrow(Forbidden);
});
test('a change to anything else still needs an action', async () => {
  await expect(d.updateTable('members').set({ tour_seen_at: new Date(), name: 'Changed' }).where('id', '=', 'local-editor').execute())
    .rejects.toThrow(/every change must belong to an action/);
});
```

Add to `ENTRY_POINTS['settings/actions.ts']`: `saveTourSeen`, calling `saveTourSeen(true)`.

- [ ] **Step 2:** Run `npx vitest run tests/db/tour.test.ts tests/server/entry-points.test.ts`. Expected: FAIL (module `tour` not found).

- [ ] **Step 3: Implement.** Migration `migration0008`, registered as `'0008_tour'`: add `tour_seen_at timestamptz`, then drop and recreate trigger `members_history_update` (see `0006_home_person.ts`) with `(to_jsonb(old) - 'home_person' - 'tour_seen_at') is distinct from (to_jsonb(new) - 'home_person' - 'tour_seen_at')`. Schema: `tour_seen_at: Opt<Date | null>`. `setTourSeen` follows `setHomePerson` (`withMemberLock`), throwing `Forbidden` unless `member.role === 'editor'`. `readTreeFor` reads the column in the same select as `home_person`. `saveTourSeen` follows `saveHomePerson`, passing `seen === true`.

- [ ] **Step 4:** In `resetE2eDatabase`, beside the `home_person` reset, set `tour_seen_at = now()` for all members, so existing browser tests are not covered by the tour.

- [ ] **Step 5:** Run `npm test && npm run typecheck`. Expected: PASS.

- [ ] **Step 6: Commit** `feat: remember whether an editor has seen the tour`

### Task 2: Stop content and card placement

**Files:**
- Create: `src/ui/tour/steps.ts`, `src/ui/tour/place.ts`, `tests/ui/tour.test.ts`

**Interfaces:**
- Produces:
  - `interface TourStep { id: 'home' | 'add' | 'facts' | 'approval' | 'password'; target: string; title: string; body: string; tab: 'add' | 'details' | null; panel: boolean }`
  - `tourSteps(person: { id: string; isHome: boolean }): TourStep[]`
  - `interface Box { left: number; top: number; width: number; height: number }`
  - `placeCard(target: Box | null, card: { width: number; height: number }, view: { width: number; height: number }): { left: number; top: number }`

Stops, in order:

| id | target | title | tab | panel | body |
|---|---|---|---|---|---|
| home | `[data-person="<id>"]` | This is you | null | false | This is your Home Person. The tree starts here, and relationships are described from you. You can change it in Settings. |
| add | `[data-tour="tab-add"]` | Add relatives | add | true | Add a parent, sibling, spouse or child of whoever is selected. New relatives are saved straight away. |
| facts | `[data-tour="add-fact"]` | Add facts | details | true | Record Birth, Death, Occupation, Education, Residence and more, plus names and notes. You can say where the information came from. Marriage and divorce are added from a couple's relationship details, under Family links. |
| approval | `[data-tour="nav-history"]` | Changes that need approval | null | false | Changes to existing people may wait for the owner's approval, and the app tells you when one does. You can leave a note for the owner, and follow your requests under History → My submissions. |
| password | `[data-tour="account"]` | Set a password | null | false | To skip the emailed code each time, open your account button and set a password under Manage account → Security. |

When `isHome` is false, stop 1 has title `Your tree` and body `The tree shows the family around the selected person. You can choose your Home Person in Settings.`

- [ ] **Step 1: Write the failing tests**

```ts
test('five stops in order', () => {
  expect(tourSteps({ id: 'I1', isHome: true }).map((s) => s.id)).toEqual(['home', 'add', 'facts', 'approval', 'password']);
  expect(tourSteps({ id: 'I1', isHome: true })[0]).toMatchObject({ target: '[data-person="I1"]', title: 'This is you' });
  expect(tourSteps({ id: 'I1', isHome: false })[0].title).toBe('Your tree');
});
test('every fact named in the tour can be added to a person', () => {
  const offered = availableFacts(false).map(([, label]) => label);
  for (const label of ['Birth', 'Death', 'Occupation', 'Education', 'Residence']) expect(offered).toContain(label);
});
const desk = { width: 1200, height: 800 }, card = { width: 300, height: 160 };
const at = (left: number, top: number, width = 100, height = 40) => ({ left, top, width, height });
test('placement', () => {
  expect(placeCard(null, card, desk)).toEqual({ left: 450, top: 320 });
  expect(placeCard(at(100, 50), card, desk)).toEqual({ left: 100, top: 102 });        // below
  expect(placeCard(at(100, 700), card, desk)).toEqual({ left: 100, top: 528 });       // above
  expect(placeCard(at(1150, 50, 40), card, desk)).toEqual({ left: 888, top: 102 });   // kept on screen
  expect(placeCard(at(900, 0, 300, 800), card, desk)).toEqual({ left: 588, top: 12 }); // beside
  expect(placeCard(at(16, 600, 100, 44), { width: 351, height: 180 }, { width: 375, height: 667 })).toEqual({ left: 12, top: 408 });
});
```

- [ ] **Step 2:** Run `npx vitest run tests/ui/tour.test.ts`. Expected: FAIL (modules not found).

- [ ] **Step 3: Implement** both files. `placeCard` uses a 12px gap and margin and tries below, above, left, right, then bottom-centre; `left` is clamped to the view; beside placements clamp `top` too.

- [ ] **Step 4:** Run the same command. Expected: PASS.

- [ ] **Step 5: Commit** `feat: add tour stops and card placement`

### Task 3: The tour on the tree page

**Files:**
- Create: `src/ui/tour/Tour.tsx`, `src/ui/tour/Tour.module.css`, `tests/e2e/tour.spec.ts`
- Modify: `src/ui/TreeApp.tsx`, `src/app/page.tsx`, `src/ui/NavLinks.tsx` (`data-tour={`nav-${l.key}`}`), `src/ui/ActionTabs.tsx` (`data-tour={`tab-${t.id}`}`), `src/ui/editor/EditPanel.tsx` (`data-tour="add-fact"` on the "Add a fact" label, person records only)

**Interfaces:**
- Consumes: `tourSteps`, `placeCard`, `saveTourSeen`, `TreeView.showTour`.
- Produces: `Tour({ steps, onStep, onClose }: { steps: TourStep[]; onStep: (step: TourStep) => void; onClose: () => void })`; `TreeApp` prop `showTour: boolean`.

- [ ] **Step 1: Write the failing browser tests.** `beforeEach`: `resetE2eDatabase()`, then on the e2e database set `tour_seen_at = null, home_person = 'I1'` for `local-editor`, and `signIn(context, 'editor')`. I1 is Omar Aziz.

```ts
const card = (page: Page) => page.getByRole('dialog');
const next = (page: Page) => card(page).getByRole('button', { name: 'Next' }).click();
```

  - `'a new editor is walked through five stops, once'`: at `/`, the dialog contains `1 of 5` and `This is you`; Back is disabled. `next` → `Add relatives`, and the button `Add relative` has `aria-expanded="true"`. `next` → `Add facts`, and `[data-tour="add-fact"]` is visible. `next` → `Changes that need approval`. `next` → `Set a password`. Click `Finish` → dialog count 0. Reload → dialog count 0.
  - `'Escape skips for good'`: press Escape → count 0; reload → count 0.
  - `'owner and viewer get no tour'`: for each, null their `tour_seen_at`, sign in, go to `/`, count 0.
  - `'stop 1 points at the Home Person, whoever was asked for'`: go to `/?person=I4` → `[data-person="I1"]` is visible and `aria-current="true"`.
  - `'every card stays on a phone screen, also after rotating'`: viewport 375×667; at each stop the dialog's `[data-testid="tour-card"]` bounding box lies inside the viewport; at stop 3 set viewport 667×375 and check again (use `expect.poll`).
  - `'a failing server leaves the tour usable'`: after load, `page.route` aborts every POST; step through to `Add facts` (card visible though its target never loads), finish → count 0; `unroute`, reload → `1 of 5` again.

- [ ] **Step 2:** Run `npm run e2e -- tour.spec.ts`. Expected: FAIL (no dialog).

- [ ] **Step 3: Implement `Tour`.**
  - A `<dialog>` opened with `showModal()`, covering the viewport, transparent, labelled by the step title. `cancel` and `close` both mean Skip.
  - Card (`data-testid="tour-card"`): `n of 5`, title, body, Back, Next (`Finish` on the last), Skip. Focus moves to Next on each step.
  - Spotlight: an absolutely placed div over the target's rect with a large `box-shadow` spread; CSS transition on position and size, off under reduced motion.
  - Measure the target every animation frame and set state only when the rect changes: this covers late-loading details, pan/zoom, resize and rotation. No target or zero size: no spotlight hole, dim everything, centre the card.
  - On a step change, once a target inside `#person-details-panel` appears, `scrollIntoView({ block: 'nearest' })` once. Never call it on canvas nodes.

- [ ] **Step 4: Wire `TreeApp`.** `page.tsx` passes `showTour={view.showTour}`. State starts from `showTour`; render `Tour` only when `mounted`. The person is `me ?? selected` (`isHome: !!me`), captured when the tour starts so it does not change under it. `onStep` (stable via `useCallback`): `select(person)`, `setMode('around')`, `setPanelOpen(step.panel)`, `setTab(step.tab ? { person, name: step.tab } : null)`, close any menu. `onClose`: hide at once, then `saveTourSeen(true)`, ignoring failure, and `router.refresh()` on success. Add `data-tour="account"` to the `.account` div.

- [ ] **Step 5:** Run `npm run e2e -- tour.spec.ts`. Expected: PASS.

- [ ] **Step 6: Commit** `feat: walk a new editor through the tree page`

### Task 4: Replay from Settings

**Files:**
- Modify: `src/ui/SettingsForm.tsx`, `src/app/settings/page.tsx`, `tests/e2e/tour.spec.ts`, `README.md`

**Interfaces:**
- Consumes: `saveTourSeen(false)`.
- Produces: `SettingsForm` prop `canReplayTour: boolean`.

- [ ] **Step 1: Write the failing tests** in `tour.spec.ts`: `'an editor can watch it again'`: skip, go to `/settings`, click `Show the tour again` → URL is `/` and the dialog contains `1 of 5`. `'only editors are offered it'`: owner and viewer at `/settings` have no such button.

- [ ] **Step 2:** Run `npm run e2e -- tour.spec.ts`. Expected: the two new tests FAIL.

- [ ] **Step 3: Implement.** The settings page passes `canReplayTour` from the member's role (Shell's `can` cannot tell editor from owner: use `whoIsVisiting()`, or add a `canReplayTour` field to the `ok` result of `treePage`). The button saves, then `router.push('/')`; errors show in the form's existing `role="alert"`.

- [ ] **Step 4:** Add to `README.md`: editors see a short tour on first sign-in and can replay it from Settings; the password stop needs passwords switched on in Clerk (done for the current dashboard on 2026-12-24; check the production instance too); run `npm run db:migrate`.

- [ ] **Step 5:** Run `npm test && npm run typecheck && npm run lint && npm run e2e`. Expected: PASS. An existing test that invites a new editor may now meet the tour; dismiss it there with Escape.

- [ ] **Step 6: Commit** `feat: replay the editor tour from Settings`
