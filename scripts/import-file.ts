import { readFileSync } from 'node:fs';
import path from 'node:path';
import { makeDb } from '../src/db/client';
import { importIntoEmptyTree } from '../src/server/dal/imports';
import { loadEnvFile } from './env';

loadEnvFile();
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const m = args.indexOf('--married');
const married = m >= 0 ? args[m + 1] : 'no';
if (!file || !['yes', 'no'].includes(married)) {
  console.error('Usage: npm run db:import -- <file.ged> [--married yes|no]');
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local.');
const d = makeDb(url);
importIntoEmptyTree(d, { id: 'local-owner', name: 'Local owner', role: 'owner' }, path.basename(file), readFileSync(file), married === 'yes')
  .then((r) => { console.log(`Imported ${r.people} people and ${r.families} families.`); return d.destroy(); })
  .catch(async (e) => { console.error(e instanceof Error ? e.message : e); await d.destroy(); process.exit(1); });
