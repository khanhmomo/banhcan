// Authenticated end-to-end verification. Uses an isolated in-memory MongoDB replica set
// and the non-production credentials test provider. Never touches real data.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';

import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { chromium } from 'playwright-core';

const PORT = 3123;
const BASE = `http://localhost:${PORT}`;
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const SCREENSHOT_DIR = 'artifacts/screenshots';

const failures = [];
function check(condition, label) {
  if (condition) console.log(`  ok: ${label}`);
  else {
    failures.push(label);
    console.error(`  FAIL: ${label}`);
  }
}

async function waitForServer(url, timeoutMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status === 307 || response.status === 200) return;
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Server did not become ready');
}

const replset = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
const mongoUri = replset.getUri();
const authSecret = randomBytes(32).toString('base64');
const env = {
  ...process.env,
  PORT: String(PORT),
  MONGODB_URI: mongoUri,
  MONGODB_DB: 'banhcan_e2e',
  AUTH_SECRET: authSecret,
  AUTH_TEST_MODE: 'test-owner@banhcan.test:e2e-password',
  AUTH_GOOGLE_ID: '',
  AUTH_GOOGLE_SECRET: '',
};

console.log('running migration against isolated in-memory database…');
const migrate = spawn('npx', ['tsx', 'scripts/migrate-db.ts'], { env, stdio: 'pipe' });
await new Promise((resolve, reject) => {
  migrate.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('migration failed'))));
});
console.log('migration ok');

console.log('starting dev server…');
const server = spawn('npx', ['next', 'dev', '-p', String(PORT)], { env, stdio: 'pipe' });
server.stderr.on('data', () => {});
let serverExited = false;
server.on('exit', () => {
  serverExited = true;
});

let browser;
try {
  await waitForServer(`${BASE}/sign-in`);
  if (serverExited) throw new Error('dev server exited early');

  browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);

  console.log('1. fail-closed redirect for unauthenticated access');
  await page.goto(`${BASE}/orders`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/sign-in/, { timeout: 60000 });
  check(page.url().includes('/sign-in'), 'unauthenticated /orders redirects to /sign-in');

  console.log('2. test credentials sign-in');
  await page.getByLabel('Test email').fill('test-owner@banhcan.test');
  await page.getByLabel('Test password').fill('e2e-password');
  await page.getByRole('button', { name: 'Sign in as test user' }).click();
  await page.waitForURL(/\/orders/, { timeout: 60000 });
  check(/\/orders/.test(page.url()), 'signed in and landed on /orders');

  console.log('3. create customer');
  await page.goto(`${BASE}/customers/new`);
  await page.getByLabel('Name').fill('E2E Test Customer');
  await page.getByLabel('Phone').fill('7135550182');
  await page.getByRole('button', { name: 'Add address' }).click();
  await page.getByLabel('Street address').fill('1000 E2E Street');
  await page.getByLabel('City').first().fill('Houston');
  await page.getByLabel('ZIP').fill('77002');
  await page.getByRole('button', { name: 'Create customer' }).click();
  await page.waitForURL(/\/customers\/[a-f\d]{24}/, { timeout: 60000 });
  check(/\/customers\/[a-f\d]{24}/.test(page.url()), 'customer created with detail page');
  check(await page.getByText('E2E Test Customer').first().isVisible(), 'customer name visible');

  console.log('4. create order end-to-end');
  await page.goto(`${BASE}/orders/new`);
  await page.getByLabel('Search customers').fill('E2E');
  await page
    .getByRole('button', { name: /E2E Test Customer/ })
    .first()
    .click();
  await page.getByRole('button', { name: /^Tray ·/ }).click();
  await page.getByRole('button', { name: /^Individual ·/ }).click();
  const notes = page.getByLabel('Portion instructions');
  await notes.first().fill('NO SHRIMP — severe allergy');
  await page.getByLabel('Portion instructions').nth(1).fill('Extra green onion');
  await page.locator('input[type="checkbox"]').first().check();
  await page.getByRole('button', { name: /Create order ·/ }).click();
  await page.waitForURL(/\/orders\/[a-f\d]{24}/, { timeout: 60000 });
  check(/\/orders\/[a-f\d]{24}$/.test(new URL(page.url()).pathname), 'order detail page opened');
  check(await page.getByText('ALLERGY —').first().isVisible(), 'allergy instruction visible');

  console.log('5. record full payment');
  await page.getByRole('button', { name: 'Full balance' }).click();
  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.getByText('Paid in full').waitFor({ timeout: 60000 });
  check(await page.getByText('Paid in full').isVisible(), 'paid in full after recording payment');

  console.log('6. kitchen state transitions');
  await page.goto(`${BASE}/kitchen`);
  await page.getByText('NO SHRIMP — severe allergy').first().waitFor({ timeout: 60000 });
  const markPrepared = page.getByRole('button', { name: 'Mark prepared' }).first();
  await markPrepared.click();
  await page.waitForTimeout(1500);
  const markPacked = page.getByRole('button', { name: 'Mark packed' }).first();
  await markPacked.click();
  await page.waitForTimeout(1500);
  check(
    (await page.getByRole('button', { name: 'Mark prepared' }).count()) >= 1,
    'other portion still pending after first packed (independent states)',
  );

  console.log('7. reports show real receipts');
  await page.goto(`${BASE}/reports`);
  await page.getByText('Receipts by method').waitFor({ timeout: 60000 });
  const receiptsText = await page.locator('main').innerText();
  check(/\$75\.00/.test(receiptsText), 'receipt total $75.00 visible in reports');

  console.log('8. screenshots');
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.goto(`${BASE}/orders`);
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${SCREENSHOT_DIR}/m1-desktop-orders.png`, fullPage: true });
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    storageState: await context.storageState(),
  });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(`${BASE}/kitchen`);
  await mobilePage.waitForTimeout(2000);
  await mobilePage.screenshot({ path: `${SCREENSHOT_DIR}/m1-mobile-kitchen.png`, fullPage: true });
  await mobilePage.goto(`${BASE}/orders/new`);
  await mobilePage.waitForTimeout(2000);
  await mobilePage.screenshot({
    path: `${SCREENSHOT_DIR}/m1-mobile-order-entry.png`,
    fullPage: true,
  });
  check(true, 'screenshots captured');

  console.log('9. unauthenticated API/server-action protection spot check');
  const loggedOut = await browser.newContext();
  const outPage = await loggedOut.newPage();
  await outPage.goto(`${BASE}/customers`);
  await outPage.waitForURL(/sign-in/, { timeout: 60000 });
  check(outPage.url().includes('/sign-in'), 'unauthenticated /customers redirects to /sign-in');
} catch (error) {
  failures.push(`e2e crashed: ${error.message}`);
  console.error(error);
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
  await replset.stop();
}

if (failures.length) {
  console.error(`\nE2E FAILED: ${failures.length} check(s) failed`);
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log('\nE2E PASSED: authenticated end-to-end verification complete');
