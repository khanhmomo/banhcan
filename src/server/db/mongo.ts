import 'server-only';

import { MongoClient, type Db } from 'mongodb';

import { getServerEnv } from '@/lib/env';

declare global {
  var __banhCanMongoClientPromise: Promise<MongoClient> | undefined;
}

export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

export function getMongoClientPromise(): Promise<MongoClient> {
  const env = getServerEnv();
  if (!env.MONGODB_URI) {
    throw new ConfigurationError(
      'MongoDB is not configured. Set MONGODB_URI in the server environment.',
    );
  }

  globalThis.__banhCanMongoClientPromise ??= new MongoClient(env.MONGODB_URI, {
    appName: 'banh-can-ops',
    maxPoolSize: 10,
    minPoolSize: 0,
    retryWrites: true,
    serverSelectionTimeoutMS: 5000,
    ignoreUndefined: true,
  }).connect();

  return globalThis.__banhCanMongoClientPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getMongoClientPromise();
  return client.db(getServerEnv().MONGODB_DB);
}
