import assert from 'node:assert/strict';
import test from 'node:test';
import { parseEnv } from '../src/lib/env-schema.ts';

test('local development env is valid without external credentials', () => {
  const env = parseEnv({ NODE_ENV: 'development' });
  assert.equal(env.APP_TIME_ZONE, 'America/Chicago');
  assert.equal(env.MONGODB_DB, 'banh_can_ops');
  assert.equal(env.MONGODB_URI, undefined);
});

test('blank environment values are treated as absent', () => {
  const env = parseEnv({ MONGODB_URI: '', AUTH_SECRET: '' });
  assert.equal(env.MONGODB_URI, undefined);
  assert.equal(env.AUTH_SECRET, undefined);
});

test('invalid values fail with explicit variable names', () => {
  assert.throws(
    () => parseEnv({ APP_TIME_ZONE: 'UTC' as never }),
    /Invalid environment configuration/,
  );
  assert.throws(() => parseEnv({ AUTH_SECRET: 'short' }), /AUTH_SECRET/);
  assert.throws(() => parseEnv({ MONGODB_URI: 'https://example.com' }), /MONGODB_URI/);
  assert.throws(() => parseEnv({ ALLOWLISTED_EMAILS: 'not-an-email' }), /ALLOWLISTED_EMAILS/);
});

test('partial OAuth configuration is rejected', () => {
  assert.throws(() => parseEnv({ AUTH_GOOGLE_ID: 'client-id' }), /configured together/);
  assert.throws(() => parseEnv({ AUTH_GOOGLE_SECRET: 'client-secret' }), /configured together/);
});
