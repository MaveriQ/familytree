import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  {
    // Only the data access layer, the database code, scripts and tests may touch the database.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/server/dal/**", "src/db/**"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          { group: ["@/db", "@/db/*", "**/db/client", "**/db/schema", "pg", "kysely"], message: "Use a function from src/server/dal instead." },
        ],
      }],
    },
  },
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-e2e/**",
    ".data/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
