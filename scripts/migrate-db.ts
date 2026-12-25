import { readFileSync } from 'node:fs';

import { MongoClient } from 'mongodb';

import { parseEnv } from '../src/lib/env-schema.ts';

for (const file of ['.env.local', '.env']) {
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    // File does not exist; process env still applies.
  }
}
import { migrateDatabase } from '../src/server/db/schema.ts';

const env = parseEnv(process.env);
if (!env.MONGODB_URI) {
  console.error(
    'MONGODB_URI is required. Copy .env.example to .env.local and configure Atlas first.',
  );
  process.exit(1);
}

const client = new MongoClient(env.MONGODB_URI, { appName: 'banh-can-ops-migration' });
try {
  await client.connect();
  const db = client.db(env.MONGODB_DB);
  await migrateDatabase(db);
  console.log(`MongoDB migration complete for database "${env.MONGODB_DB}".`);
} finally {
  await client.close();
}
