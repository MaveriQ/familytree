# Family tree viewer

A read-only web app that opens a GEDCOM file and shows the family around one person, or the whole tree, with relationship labels such as "first cousins" and "your mother's sister".

**It has no sign-in. Keep it on your own computer.** Both the development and the production commands listen on `127.0.0.1` only, so nobody else on the network can reach it. Do not change that, and do not put it on a server, until sign-in has been added.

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

Then open <http://127.0.0.1:3000>. Optional: `FAMILY_START=I35` opens on that person (the id from the file) instead of the first person in the tree. To add more files later, use the Import page, which asks before it merges anyone.

`FAMILY_ACT_AS=owner|editor|viewer` chooses who the app acts as until sign-in exists (owner if it isn't set). A view-only member is never sent living people's details, so this is how to see what they see. Keep the app on `127.0.0.1`.

"This is me" is remembered in your browser only, under a random key kept in the database. If you used the earlier version that read a file directly, you will choose it once again.

For development, use `npm run dev` in place of the build and start steps.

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
