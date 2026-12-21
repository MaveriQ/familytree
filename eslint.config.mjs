import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Who may import what. A later block replaces an earlier one for the files it names, so each block lists everything it restricts.
const db = { group: ["@/db", "@/db/*", "**/db/client", "**/db/schema", "pg", "kysely"], message: "Use a function from src/server/dal instead." };
const clerkAny = { group: ["@clerk/*"], message: "Only src/server/auth, src/proxy.ts and the sign-in screens talk to Clerk." };
const clerkServer = { group: ["@clerk/nextjs/server", "@clerk/backend", "@clerk/backend/*", "@clerk/nextjs/internal", "@clerk/shared", "@clerk/shared/*"], message: "Only src/server/auth and src/proxy.ts talk to Clerk's server side." };
const operator = { group: ["**/dal/operator", "./operator"], message: "The operator write path is for the owner command only." };
const claim = { group: ["**/dal/members", "./members"], importNames: ["claimLocalOwner"], message: "The owner claim is for scripts/claim-owner.ts only." };
const clerkUi = { name: "@clerk/nextjs", message: "Only the layout, the sign-in pages, ClerkAccountButton and SwitchAccount use Clerk's components." };
const restrict = (patterns, paths = []) => ({ rules: { "no-restricted-imports": ["error", { patterns, paths }] } });
// Dynamic imports of the same modules, which no-restricted-imports does not see.
const noDynamic = { "no-restricted-syntax": ["error", { selector: "ImportExpression[source.value=/(dal\\/(members|operator)|@clerk\\/)/]", message: "Import this statically from an allowed place." }] };

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Pages, routes, actions and screens: no database, no Clerk, no operator path, no owner claim.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/server/dal/**", "src/db/**"],
    ...restrict([db, clerkAny, operator, claim]),
    rules: { ...restrict([db, clerkAny, operator, claim]).rules, ...noDynamic },
  },
  {
    // The data access layer and the database code may use the database, but never Clerk, the operator path or the claim.
    files: ["src/server/dal/**/*.ts", "src/db/**/*.ts"],
    ...restrict([clerkAny, operator, claim]),
  },
  {
    // The one place that uses the operator path.
    files: ["src/server/dal/members.ts"],
    ...restrict([clerkAny]),
  },
  {
    files: ["src/server/auth/**/*.{ts,tsx}", "src/proxy.ts"],
    rules: { ...restrict([db, operator, claim], [clerkUi]).rules, "no-restricted-syntax": "off" },
  },
  {
    // Clerk's components, in the few files that show them.
    files: ["src/app/layout.tsx", "src/app/sign-in/**/*.tsx", "src/app/sign-up/**/*.tsx", "src/ui/ClerkAccountButton.tsx", "src/ui/SwitchAccount.tsx"],
    ...restrict([db, clerkServer, operator, claim]),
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
