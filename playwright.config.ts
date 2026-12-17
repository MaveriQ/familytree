import { defineConfig } from '@playwright/test';

const PORT = 3100;
// The browser tests use their own database, which is emptied and refilled. Never the one in .env.local.
process.env.E2E_DATABASE_URL ??= 'postgres://familytree:familytree@127.0.0.1:5433/familytree_e2e';

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  timeout: 30_000,
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1400, height: 900 },
    // Optional: use a browser that is already installed, instead of the one Playwright downloads.
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {},
  },
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/favicon.ico`,   // not the page: it needs the database, which the global setup creates
    timeout: 240_000,
    reuseExistingServer: false,
    // The empty Clerk keys override any real ones in .env.local (Next does not replace variables that are already set).
    env: {
      DATABASE_URL: process.env.E2E_DATABASE_URL, FAMILY_START: 'I7', NEXT_DIST_DIR: '.next-e2e',
      FAMILY_TEST_SIGN_IN: '1', CLERK_SECRET_KEY: '', NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: '', FAMILY_APP_URL: `http://127.0.0.1:${PORT}`,
    },
  },
});
