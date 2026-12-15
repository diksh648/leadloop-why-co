// Copies schema.sql into lib/schema.ts so the local PGlite fallback can run
// the exact same schema without reading files at runtime.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sql = readFileSync(join(root, 'schema.sql'), 'utf8');
const output = `// Generated from schema.sql by scripts/sync-schema.mjs. Do not edit by hand.\nexport const SCHEMA_SQL = ${JSON.stringify(sql)};\n`;

mkdirSync(join(root, 'lib'), { recursive: true });
writeFileSync(join(root, 'lib', 'schema.ts'), output);
console.log('Synced schema.sql -> lib/schema.ts');
