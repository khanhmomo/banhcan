// Start a persistent QA environment: isolated in-memory mongo + stress data +
// active trip + production server. Prints READY when up. Used for interactive
// measurement iteration. Kill with SIGTERM.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

const PORT = 3199;
const replset = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
const env = {
  ...process.env,
  PORT: String(PORT),
  MONGODB_URI: replset.getUri(),
  MONGODB_DB: 'banhcan_qaenv',
  SESSION_SECRET: randomBytes(32).toString('base64'),
  ACCESS_PASSCODE: 'qa-passcode',
  ROUTING_PROVIDER: 'fake',
  ALLOW_TEST_PROVIDER: 'true',
  APP_TIME_ZONE: 'America/Chicago',
};

function run(command, args, runEnv) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: runEnv, stdio: 'pipe' });
    let output = '';
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('exit', (code) =>
      code === 0 ? resolve(output) : reject(new Error(`${command} failed: ${output.slice(-1500)}`)),
    );
  });
}

console.log('migrating…');
await run('npx', ['tsx', 'scripts/migrate-db.ts'], env);
console.log('seeding…');
await run('npx', ['tsx', '--tsconfig', 'tests/tsconfig.json', 'scripts/seed-demo.ts'], env);
console.log('preparing trip…');
await run('npx', ['tsx', '--tsconfig', 'tests/tsconfig.json', 'scripts/mobile-qa-prep.ts'], env);
console.log('building…');
await run('npx', ['next', 'build'], env);

const server = spawn('npx', ['next', 'start', '-p', String(PORT)], {
  env,
  stdio: 'pipe',
  detached: true,
});
server.stdout.on('data', () => {});
server.stderr.on('data', (d) => process.stderr.write(d));

for (let i = 0; i < 90; i += 1) {
  try {
    const res = await fetch(`http://localhost:${PORT}/sign-in`);
    if (res.ok) break;
  } catch {
    /* retry */
  }
  await new Promise((r) => setTimeout(r, 1000));
}
console.log(`READY http://localhost:${PORT} passcode=qa-passcode`);
console.log(`REPLSET ${replset.getUri()}`);
const { writeFileSync } = await import('node:fs');
writeFileSync('.qa-replset-uri', replset.getUri());
process.on('SIGTERM', async () => {
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill();
  }
  await replset.stop();
  process.exit(0);
});
process.on('SIGINT', async () => {
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill();
  }
  await replset.stop();
  process.exit(0);
});
// keep alive
await new Promise(() => {});
