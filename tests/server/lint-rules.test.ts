import { ESLint } from 'eslint';
import { expect, test } from 'vitest';

const eslint = new ESLint({ cwd: process.cwd() });
const errorsFor = async (file: string, code: string) =>
  (await eslint.lintText(code, { filePath: file })).flatMap((r) => r.messages).filter((m) => m.ruleId === 'no-restricted-imports').length;

const SERVER = "import { auth } from '@clerk/nextjs/server';\nexport const x = auth;\n";
const UI = "import { UserButton } from '@clerk/nextjs';\nexport const x = UserButton;\n";
const OPERATOR = "import { withOperatorAction } from '@/server/dal/operator';\nexport const x = withOperatorAction;\n";
const CLAIM = "import { claimLocalOwner } from '@/server/dal/members';\nexport const x = claimLocalOwner;\n";
const OTHER_MEMBERS = "import { inviteMember } from '@/server/dal/members';\nexport const x = inviteMember;\n";

test('the server side of Clerk is for src/server/auth and src/proxy.ts only', async () => {
  for (const f of ['src/server/auth/identity.ts', 'src/proxy.ts']) expect(await errorsFor(f, SERVER)).toBe(0);
  for (const f of ['src/app/page.tsx', 'src/ui/Shell.tsx', 'src/app/layout.tsx', 'src/server/dal/member.ts']) expect(await errorsFor(f, SERVER)).toBeGreaterThan(0);
});
test("Clerk's components are for the layout, the sign-in pages, the account button and the account switch only", async () => {
  for (const f of ['src/app/layout.tsx', 'src/app/sign-in/[[...sign-in]]/page.tsx', 'src/app/sign-up/[[...sign-up]]/page.tsx', 'src/ui/ClerkAccountButton.tsx', 'src/ui/SwitchAccount.tsx'])
    expect(await errorsFor(f, UI)).toBe(0);
  for (const f of ['src/app/page.tsx', 'src/ui/Shell.tsx', 'src/ui/Gate.tsx', 'src/server/auth/identity.ts']) expect(await errorsFor(f, UI)).toBeGreaterThan(0);
});
test('no page, route or action can reach the operator write path or the owner claim', async () => {
  for (const f of ['src/app/page.tsx', 'src/app/members/actions.ts', 'src/ui/Shell.tsx']) {
    expect(await errorsFor(f, OPERATOR)).toBeGreaterThan(0);
    expect(await errorsFor(f, CLAIM)).toBeGreaterThan(0);
  }
  expect(await errorsFor('src/app/members/actions.ts', OTHER_MEMBERS)).toBe(0);   // the rest of members.ts is fine
  expect(await errorsFor('scripts/claim-owner.ts', CLAIM)).toBe(0);
});
test('the database rule still holds', async () => {
  expect(await errorsFor('src/app/page.tsx', "import { db } from '@/db/client';\nexport const x = db;\n")).toBeGreaterThan(0);
});

const lint = async (file: string, code: string) =>
  (await eslint.lintText(code, { filePath: file })).flatMap((r) => r.messages).filter((m) => m.ruleId === 'no-restricted-imports' || m.ruleId === 'no-restricted-syntax').length;
test('the operator path and the owner claim cannot be reached by another route in', async () => {
  const OP_REL = "import { withOperatorAction } from './operator';\nexport const x = withOperatorAction;\n";
  const CLAIM_REL = "import { claimLocalOwner } from './members';\nexport const x = claimLocalOwner;\n";
  const CLAIM_DEEP = "import { claimLocalOwner } from '../../server/dal/members';\nexport const x = claimLocalOwner;\n";
  const CLAIM_NS = "import * as m from '@/server/dal/members';\nexport const x = m;\n";
  const CLAIM_DYN = "export const x = () => import('@/server/dal/members');\n";
  expect(await lint('src/server/dal/page-data.ts', OP_REL)).toBeGreaterThan(0);
  expect(await lint('src/server/dal/member.ts', CLAIM_REL)).toBeGreaterThan(0);
  expect(await lint('src/app/members/actions.ts', CLAIM_DEEP)).toBeGreaterThan(0);
  expect(await lint('src/app/members/actions.ts', CLAIM_NS)).toBeGreaterThan(0);
  expect(await lint('src/app/members/actions.ts', CLAIM_DYN)).toBeGreaterThan(0);
  expect(await lint('src/server/dal/members.ts', OP_REL)).toBe(0);     // the one place that may
});
test("any other Clerk package is as restricted as Clerk's server side", async () => {
  for (const pkg of ['@clerk/backend', '@clerk/nextjs/internal', '@clerk/shared'])
    expect(await lint('src/app/page.tsx', `import * as c from '${pkg}';\nexport const x = c;\n`)).toBeGreaterThan(0);
});
