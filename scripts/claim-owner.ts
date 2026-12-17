import { makeDb } from '../src/db/client';
import { claimLocalOwner } from '../src/server/dal/members';
import { AccessError } from '../src/server/errors';
import { loadEnvFile } from './env';

loadEnvFile();
const args = process.argv.slice(2);
const value = (flag: string) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const email = value('--email'), name = value('--name');
const confirm = args.includes('--confirm'), relink = args.includes('--relink');
if (!email || !name) {
  console.error('Usage: npm run owner:claim -- --email <address> --name "<your name>" [--relink] [--confirm]');
  process.exit(1);
}
if (!confirm) {
  console.log(`This would make ${email} the owner. First invite ${email} (or create that account) in your Clerk dashboard, using exactly this address. Then run the same command again with --confirm.`);
  process.exit(0);
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local.');
const d = makeDb(url);
claimLocalOwner(d, { name, email }, relink ? { relink: true } : {})
  .then(async () => {
    console.log(`Done. Open the app, sign in with ${email} and choose "Join the family tree" within 14 days. If you typed the wrong address, run the command again with the right one.`);
    await d.destroy();
  })
  .catch(async (e) => {
    console.error(e instanceof AccessError ? e.message : e);
    await d.destroy();
    process.exit(1);
  });
