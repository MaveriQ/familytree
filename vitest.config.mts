import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { loadEnvFile } from './scripts/env';

loadEnvFile(); // DATABASE_URL for the database tests

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  test: {
    exclude: ['tests/e2e/**', 'node_modules/**', '.next/**', '.next-e2e/**', 'shajra-landing/**'],
    globalSetup: ['tests/db/global-setup.ts'],
    fileParallelism: true,
    testTimeout: 20000,
    hookTimeout: 60000,
    // Automated tests never contact Clerk: whatever .env.local holds, these stay blank. DB_POOL_MAX keeps many throwaway databases under PostgreSQL's connection limit.
    env: { DB_POOL_MAX: '3', DB_POOL_IDLE: '300', CLERK_SECRET_KEY: '', NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: '', FAMILY_TEST_SIGN_IN: '' },
  },
});
