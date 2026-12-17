import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Who may import what. A later block replaces an earlier one for the files it names, so each block lists everything it restricts.
const db = { group: ["@/db", "@/db/*", "**/db/client", "**/db/schema", "pg", "kysely"], message: "Use a function from src/server/dal instead." };
const clerkServer = { group: ["@clerk/nextjs/server"], message: "Only src/server/auth and src/proxy.ts talk to Clerk's server side." };
const operator = { group: ["**/dal/operator"], message: "The operator write path is for the owner command only." };
const clerkUi = { name: "@clerk/nextjs", message: "Only the layout, the sign-in pages, AccountButton and SwitchAccount use Clerk's components." };
const claim = { name: "@/server/dal/members", importNames: ["claimLocalOwner"], message: "The owner claim is for scripts/claim-owner.ts only." };
const restrict = (patterns, paths) => ({ rules: { "no-restricted-imports": ["error", { patterns, paths }] } });

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Only the data access layer, the database code, scripts and tests may touch the database.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/server/dal/**", "src/db/**"],
    ...restrict([db, clerkServer, operator], [clerkUi, claim]),
  },
  {
    // The data access layer and the database code may use the database, but never talk to Clerk directly.
    files: ["src/server/dal/**/*.ts", "src/db/**/*.ts"],
    ...restrict([clerkServer], [clerkUi]),
  },
  {
    files: ["src/server/auth/**/*.{ts,tsx}", "src/proxy.ts"],
    ...restrict([db, operator], [clerkUi, claim]),
  },
  {
    files: ["src/app/layout.tsx", "src/app/sign-in/**/*.tsx", "src/app/sign-up/**/*.tsx", "src/ui/AccountButton.tsx", "src/ui/SwitchAccount.tsx"],
    ...restrict([db, clerkServer, operator], [claim]),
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
