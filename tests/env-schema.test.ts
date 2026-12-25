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
  const env = parseEnv({ MONGODB_URI: '', SESSION_SECRET: '', ACCESS_PASSCODE: '' });
  assert.equal(env.MONGODB_URI, undefined);
  assert.equal(env.SESSION_SECRET, undefined);
  assert.equal(env.ACCESS_PASSCODE, undefined);
});

test('invalid values fail with explicit variable names', () => {
  assert.throws(
    () => parseEnv({ APP_TIME_ZONE: 'UTC' as never }),
    /Invalid environment configuration/,
  );
  assert.throws(() => parseEnv({ SESSION_SECRET: 'short' }), /SESSION_SECRET/);
  assert.throws(() => parseEnv({ ACCESS_PASSCODE: 'abc' }), /ACCESS_PASSCODE/);
  assert.throws(() => parseEnv({ MONGODB_URI: 'https://example.com' }), /MONGODB_URI/);
});

test('valid access-control configuration is accepted', () => {
  const env = parseEnv({
    SESSION_SECRET: 'x'.repeat(32),
    ACCESS_PASSCODE: '4921',
  });
  assert.equal(env.ACCESS_PASSCODE, '4921');
});
