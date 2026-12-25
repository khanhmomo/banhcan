// End-to-end verification of the shared passcode system and core operations.
// Uses an isolated in-memory MongoDB replica set. Never touches real data.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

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
  SESSION_SECRET: authSecret,
  ACCESS_PASSCODE: 'e2e-test-passcode',
};

console.log('running migration against isolated in-memory database…');
const migrate = spawn('npx', ['tsx', 'scripts/migrate-db.ts'], { env, stdio: 'pipe' });
await new Promise((resolve, reject) => {
  migrate.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('migration failed'))));
});
console.log('migration ok');

console.log('starting dev server…');
const server = spawn('npx', ['next', 'dev', '-p', String(PORT)], { env, stdio: 'pipe' });
server.stdout.on(
  'data',
  (chunk) => process.env.E2E_DEBUG && process.stdout.write(`[server] ${chunk}`),
);
server.stderr.on('data', (chunk) => process.stdout.write(`[server-err] ${chunk}`));
server.on('exit', (code) => console.log(`server exited with code ${code}`));
server.stderr.on('data', () => {});
let serverExited = false;
server.on('exit', () => {
  serverExited = true;
});

let browser;
try {
  await waitForServer(`${BASE}/sign-in`);
  if (serverExited) throw new Error('dev server exited early');

  // Prefer the locally installed Edge browser on macOS dev machines; fall back to the
  // Playwright-managed chromium used in CI.
  browser = existsSync(EDGE)
    ? await chromium.launch({ executablePath: EDGE, headless: true })
    : await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);

  console.log('1. fail-closed redirect for unauthenticated access');
  await page.goto(`${BASE}/orders`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/sign-in/, { timeout: 60000 });
  check(page.url().includes('/sign-in'), 'unauthenticated /orders redirects to /sign-in');
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: `${SCREENSHOT_DIR}/ui-passcode.png` });

  console.log('2. passcode sign-in with wrong-then-correct passcode');
  await page.getByRole('textbox', { name: 'Passcode' }).fill('wrong-passcode');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByText('Incorrect passcode').waitFor({ timeout: 60000 });
  check(await page.getByText('Incorrect passcode').isVisible(), 'wrong passcode shows error');
  await page.getByRole('textbox', { name: 'Passcode' }).fill('e2e-test-passcode');
  await page.getByRole('textbox', { name: 'Device name (optional)' }).fill('E2E runner');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.waitForURL(/\/orders/, { timeout: 60000 });
  check(/\/orders/.test(page.url()), 'unlocked and landed on /orders');

  console.log('3. create customer');
  await page.goto(`${BASE}/customers/new`);
  await page.getByLabel('Name').fill('E2E Test Customer');
  await page.getByLabel('Phone').fill('7135550182');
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
  await page.getByLabel('Delivery address').fill('1000 E2E Street, Houston, TX 77002');
  await page.getByRole('button', { name: 'Add one Party Tray' }).click();
  await page.getByRole('button', { name: 'Add one Individual Portion' }).click();
  await page.getByRole('button', { name: 'Portion 1 details' }).click();
  await page.getByLabel('Instructions for portion 1').fill('NO SHRIMP — severe allergy');
  await page.getByRole('checkbox', { name: 'Allergy' }).first().check();
  await page.getByRole('button', { name: 'Portion 2 details' }).click();
  await page.getByLabel('Instructions for portion 2').fill('Extra green onion');
  await page.locator('button:visible', { hasText: 'Create order' }).first().click();
  await page.waitForURL(/\/orders\/[a-f\d]{24}/, { timeout: 60000 });
  check(/\/orders\/[a-f\d]{24}$/.test(new URL(page.url()).pathname), 'order detail page opened');
  check(
    await page
      .getByText(/Allergy: NO SHRIMP/)
      .first()
      .isVisible(),
    'allergy instruction visible',
  );

  console.log('5. record full payment');
  await page.getByRole('button', { name: 'Full balance' }).click();
  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.getByText('Paid in full').waitFor({ timeout: 60000 });
  check(await page.getByText('Paid in full').isVisible(), 'paid in full after recording payment');
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: `${SCREENSHOT_DIR}/ui-desktop-order-detail.png`, fullPage: true });

  console.log('6. kitchen state transitions');
  await page.goto(`${BASE}/kitchen`);
  await page.getByText('NO SHRIMP — severe allergy').first().waitFor({ timeout: 60000 });
  const prepareButtons = page.getByRole('button', { name: 'Prepare', exact: true });
  await prepareButtons.first().click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Pack', exact: true }).first().click();
  await page.waitForTimeout(1500);
  check(
    (await page.getByRole('button', { name: 'Prepare', exact: true }).count()) >= 1,
    'other portion still pending after first packed (independent states)',
  );

  console.log('6b. unresolved location order → warning → resolution');
  await page.goto(`${BASE}/orders/new`);
  await page.getByLabel('Search customers').fill('E2E');
  await page
    .getByRole('button', { name: /E2E Test Customer/ })
    .first()
    .click();
  await page.getByLabel('Delivery address').fill('Nhà của Kha');
  await page.waitForTimeout(400);
  check(
    await page.getByText(/Not a recognized address/).isVisible(),
    'unresolved interpretation hint shown during entry',
  );
  await page.getByRole('button', { name: 'Add one Individual Portion' }).click();
  await page.locator('button:visible', { hasText: 'Create order' }).first().click();
  await page.waitForURL(/\/orders\/[a-f\d]{24}/, { timeout: 60000 });
  check(
    await page
      .getByText(/Address required/)
      .first()
      .isVisible(),
    'unresolved order flagged with Address required',
  );

  await page.getByRole('button', { name: 'Resolve location' }).click();
  await page
    .getByLabel('Resolve location text')
    .fill(
      'https://www.google.com/maps/place/Nha+cua+Kha/@29.76,-95.36,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
    );
  await page.getByLabel('Save to Address Book as').fill('Nhà của Kha');
  await page.getByRole('button', { name: 'Save resolution' }).click();
  await page.getByText('Confirmed for delivery').waitFor({ timeout: 60000 });
  check(true, 'location resolved with maps link and confirmed for delivery');
  check(
    await page.getByRole('link', { name: /Open in Google Maps/ }).isVisible(),
    'google maps link available on order',
  );

  console.log('6c. saved location auto-links on next order');
  await page.goto(`${BASE}/orders/new`);
  await page.getByLabel('Search customers').fill('E2E');
  await page
    .getByRole('button', { name: /E2E Test Customer/ })
    .first()
    .click();
  await page.getByLabel('Delivery address').fill('nha cua kha');
  await page.waitForTimeout(700);
  const suggestion = page.getByRole('option', { name: /Nhà của Kha/ });
  check(
    await suggestion.first().isVisible(),
    'accent-insensitive saved location suggestion appears',
  );
  await suggestion.first().click();
  check(
    await page.getByText('Linked to a saved location').isVisible(),
    'selecting suggestion links the saved location',
  );

  console.log('6d. address book management');
  await page.goto(`${BASE}/locations`);
  await page.getByText('Nhà của Kha').first().waitFor({ timeout: 60000 });
  check(true, 'resolved location appears in Address Book');

  console.log('7. reports show real receipts');
  await page.goto(`${BASE}/reports`);
  await page.getByText('Receipts by method').waitFor({ timeout: 60000 });
  const receiptsText = await page.locator('main').innerText();
  check(/\$75\.00/.test(receiptsText), 'receipt total $75.00 visible in reports');

  console.log('8a. session persists across navigation and logout works');
  await page.goto(`${BASE}/reports`);
  await page.waitForTimeout(1500);
  check(!page.url().includes('/sign-in'), 'session persists across navigation');
  await page.getByRole('button', { name: 'Lock device' }).first().click();
  await page.waitForURL(/sign-in/, { timeout: 60000 });
  check(page.url().includes('/sign-in'), 'logout returns to passcode screen');
  await page.goto(`${BASE}/orders`);
  await page.waitForURL(/sign-in/, { timeout: 60000 });
  check(page.url().includes('/sign-in'), 'session is gone after logout');
  await page.getByRole('textbox', { name: 'Passcode' }).fill('e2e-test-passcode');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.waitForURL(/\/orders/, { timeout: 60000 });

  console.log('8. screenshots');
  await page.goto(`${BASE}/orders`);
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${SCREENSHOT_DIR}/ui-desktop-orders.png`, fullPage: true });
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    storageState: await context.storageState(),
  });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(`${BASE}/kitchen`);
  await mobilePage.waitForTimeout(2000);
  await mobilePage.screenshot({ path: `${SCREENSHOT_DIR}/ui-mobile-kitchen.png`, fullPage: true });
  await mobilePage.goto(`${BASE}/orders/new`);
  await mobilePage.waitForTimeout(2000);
  await mobilePage.screenshot({
    path: `${SCREENSHOT_DIR}/ui-mobile-order-entry.png`,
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
