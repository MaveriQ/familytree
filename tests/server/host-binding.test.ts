import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts as Record<string, string>;

// With Clerk, Next proxies its own rewrites to `localhost`, so the server must be started with `-H localhost`
// (which is loopback only). `-H 127.0.0.1` made every page except the first redirect fail with "socket hang up".
test.each(['dev', 'start'])('npm run %s listens on localhost only', (name) => {
  expect(scripts[name]).toMatch(/ -H localhost(\s|$)/);
  expect(scripts[name]).not.toMatch(/0\.0\.0\.0|::\b|-H\s*$/);
});
