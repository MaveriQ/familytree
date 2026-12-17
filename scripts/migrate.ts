import { makeDb } from '../src/db/client';
import { migrate } from '../src/db/migrations';
import { loadEnvFile } from './env';

loadEnvFile();
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local.');
const d = makeDb(url);
migrate(d).then(() => { console.log('Database is up to date.'); return d.destroy(); }).catch((e) => { console.error(e); process.exit(1); });
