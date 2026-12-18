import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { authMode } from '../src/server/auth/mode';

authMode();
const builtKey = readFileSync('.release-clerk-key', 'utf8').trim();
if (builtKey !== process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
  throw new Error('The Clerk publishable key must match the release build.');
}
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL before starting the release.');

const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '0.0.0.0'], { stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => process.exit(code ?? (signal === 'SIGTERM' ? 143 : 1)));
