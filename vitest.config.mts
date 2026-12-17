import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { loadEnvFile } from './scripts/env';

loadEnvFile(); // DATABASE_URL for the database tests

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  test: {
    exclude: ['tests/e2e/**', 'node_modules/**', '.next/**', '.next-e2e/**'],
    globalSetup: ['tests/db/global-setup.ts'],
    fileParallelism: true,
    testTimeout: 20000,
    hookTimeout: 60000,
    env: { DB_POOL_MAX: '3' },   // many throwaway databases are open at once; keep under PostgreSQL's connection limit
  },
});
