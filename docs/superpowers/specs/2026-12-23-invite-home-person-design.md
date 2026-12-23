# Link an invitation to a person in the tree: design

## Intent
Most invitees are already in the tree and are invited so they can extend their side of it. The owner links the invitation to their record. When they join, that record is their Home Person and the tree opens centred on it.

Not goals: linking existing members or already-sent invitations from the Members page, adding a person from the invite form, blocking invitations for people not in the tree.

## Approaches
- **Home Person stored on the server (picked).** One value per member, the same on every device.
- Server value only as a first default, browser setting overriding it. Less change, but two places can disagree.

## Design
**Database** (migration 0006): `members.home_person text null`. A value that names no current person is ignored.

**Home Person**
- Read from the server for the tree and Settings. Settings saves and clears it on the server.
- A choice already saved in a browser is copied to the server once, if the server has none.
- Each member changes only their own.
- With none set, the home icon goes to the tree's starting person (today I35, Haris Jabbar). Relationship wording ("your ...") and Settings use only the member's own choice.
- Merging two people moves links to the surviving record. Undoing the merge does not move them back.
- Removing a person leaves the value in place, so undoing the removal restores it.

**Invite form**
- Typing a name searches the tree as you type, listing matches with their parents and partners.
- Green check: a record is picked. A single match with exactly the typed name is picked automatically.
- Red cross, "Not in the tree": no matches. Sending still works, with no Home Person.
- Matches but none picked: a prompt to pick one, with neither mark. Sending still works, with no Home Person.
- Picking fills in the name. Editing the name clears the pick.
- Marks have text for screen readers, not colour alone.

**Sending:** the server accepts the invitation's person only if they are in the tree now. "Send again" keeps the link.

## Checks
- Database tests: invite with and without a person, unknown person refused, join keeps the link, set and clear, merge.
- Browser tests: check, cross and duplicate names; an invitee joins and lands centred on their record.

## Rollout
Back up, run the migration, then switch to the new release. The new column is nullable, so the previous release still runs if rolled back.
