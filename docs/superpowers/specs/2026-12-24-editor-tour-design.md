# First sign-in tour for editors: design

## Intent
Show a new editor, who is reasonably tech savvy, what they can do, by pointing at the real app.

**Goals:** adding relatives, adding facts, how approval works, setting a password.
**Not now:** a viewer tour (later), an owner tour, a Search stop (evident).
**Anti-goals:** getting in the way (it can always be skipped), or telling editors something untrue.

## Approaches
- **A. Our own spotlight tour (chosen).** Highlights real elements and can open tabs first. No new dependency; we handle positioning.
- **B. Tour library (driver.js).** Positioning is ready-made, but tab opening and styling are still ours, plus a dependency.
- **C. Slideshow of pictures.** Simplest, but does not point at the app.

## Behaviour
- Starts by itself on the tree page for an editor who has not seen it.
- Dims the page, highlights one element, and shows a card with the step number, Back, Next and Skip. The highlight glides between stops; no motion if the device asks for reduced motion.
- Esc means Skip. Keyboard focus stays in the card.
- Skip is followed by a short popup saying the tour can be watched again from Settings. Finish is not.
- Works on desktop and phone. On a phone the person panel opens for the stops that need it.
- Finish or Skip marks it seen. Closing the browser midway shows it again next time.
- Settings has "Show the tour again", for editors only.

## Stops
| # | Points at | Says |
|---|---|---|
| 1 | Their own box in the tree | This is you, your Home Person. The tree starts here and relationships are described from you. You can change it in Settings. |
| 2 | "Add relative" tab | Add a parent, sibling, spouse or child. New relatives save straight away. |
| 3 | "Add a fact" in "Details and facts" | The kinds of facts (taken from `src/edit/facts.ts`), names and notes, and the optional information source. |
| 4 | "History" link | Changes to existing people may wait for the owner's approval, and the app tells you when one does. You can leave a note for the owner, and follow your requests under History → My submissions. |
| 5 | Account button | To skip the emailed code each time, set a password under Manage account → Security. |

Every new invitation already has a Home Person. If it is missing, stop 1 points at the selected person and says so without "you".

## Remembering it
A new nullable column on `members` (migration 0008), saved per account. The members history trigger must ignore it, as it ignores `home_person`, so it never appears in edit history.

## Needed outside the code
Passwords must be switched on in the Clerk dashboard before release, or stop 5 points at an option that is not there.

## Separate change
A new fact added to an existing person currently waits for approval, even on a person the editor just added. To be fixed on its own. Stop 4 is worded to be true both before and after.

## My calls
- Editors who already have accounts also see the tour once.
- A viewer later made an editor sees it then.

## Left to the builder
Component structure, positioning, exact wording and styling. Existing browser tests sign in as an editor, so their seeded members need the tour marked as seen. Add tests for: first show, skip, replay, not shown to owner or viewer, and no history entry.
