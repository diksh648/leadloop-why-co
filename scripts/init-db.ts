// Applies schema.sql to the Postgres database in DATABASE_URL.
// Usage: npm run db:init
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

async function main() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL is not set. Add it to .env.local or the Vercel project settings.');
  }

  const isLocal = /(^|@)(localhost|127\.0\.0\.1|\[::1\])(:|$)/i.test(url);
  const pool = new Pool({
    connectionString: url,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  });

  try {
    const sql = readFileSync(join(process.cwd(), 'schema.sql'), 'utf8');
    await pool.query(sql);
    console.log('Schema applied. Table "leads" is ready.');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
