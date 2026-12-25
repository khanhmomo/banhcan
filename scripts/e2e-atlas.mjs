/**
 * Full-stack verification against live MongoDB Atlas.
 * Boots the production build with the REAL passcode/session secret from
 * .env.local, but overrides MONGODB_DB to an isolated scratch database
 * that is dropped afterwards. The operational database is never written.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

import { MongoClient } from 'mongodb';
import { chromium } from 'playwright';

for (const file of ['.env.local']) {
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    // missing
  }
}

const PORT = 3124;
const BASE = `http://localhost:${PORT}`;
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const SCRATCH_DB = `${process.env.MONGODB_DB}_e2e_scratch`;
const passcode = process.env.ACCESS_PASSCODE;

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
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Server did not become ready');
}

const env = { ...process.env, PORT: String(PORT), MONGODB_DB: SCRATCH_DB };

console.log('migrating scratch database on Atlas…');
const migrate = spawn('npx', ['tsx', 'scripts/migrate-db.ts'], { env, stdio: 'pipe' });
await new Promise((resolve, reject) => {
  migrate.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('migration failed'))));
});

console.log('starting production server (real passcode, scratch database)…');
const server = spawn('npx', ['next', 'start', '-p', String(PORT)], { env, stdio: 'pipe' });

let browser;
try {
  await waitForServer(`${BASE}/sign-in`);

  // health endpoint
  const health = await fetch(`${BASE}/api/health`);
  const healthBody = await health.json().catch(() => ({}));
  check(health.ok && healthBody.ok === true, '/api/health reports ok against Atlas');

  browser = existsSync(EDGE)
    ? await chromium.launch({ executablePath: EDGE, headless: true })
    : await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);

  console.log('1. fail-closed + real passcode unlock');
  await page.goto(`${BASE}/orders`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/sign-in/);
  check(page.url().includes('/sign-in'), 'unauthenticated /orders redirects to /sign-in');
  await page.getByRole('textbox', { name: 'Passcode' }).fill('definitely-wrong');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByText('Incorrect passcode').waitFor();
  check(true, 'wrong passcode rejected');
  await page.getByRole('textbox', { name: 'Passcode' }).fill(passcode);
  await page.getByRole('textbox', { name: 'Device name (optional)' }).fill('Atlas verification');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.waitForURL(/\/orders/);
  check(/\/orders/.test(page.url()), 'real passcode unlocks the app');
  const cookies = await context.cookies();
  const sessionCookie = cookies.find((c) => c.name === 'bc_session');
  check(!!sessionCookie && sessionCookie.httpOnly, 'session cookie is httpOnly');

  console.log('2. create customer through the UI');
  await page.goto(`${BASE}/customers/new`);
  await page.getByLabel('Name').fill('Atlas Live Verify');
  await page.getByLabel('Phone').fill('7135550182');
  await page.getByRole('button', { name: 'Add address' }).click();
  await page.getByLabel('Street address').fill('1000 Atlas Street');
  await page.getByLabel('City').first().fill('Houston');
  await page.getByLabel('ZIP').fill('77002');
  await page.getByRole('button', { name: 'Create customer' }).click();
  await page.waitForURL(/\/customers\/[a-f\d]{24}/);
  check(true, 'customer created on Atlas through the app');

  console.log('3. create order through the UI');
  await page.goto(`${BASE}/orders/new`);
  await page.getByLabel('Search customers').fill('Atlas');
  await page
    .getByRole('button', { name: /Atlas Live Verify/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Add one Party Tray' }).click();
  await page.getByRole('button', { name: 'Add one Individual Portion' }).click();
  await page.getByRole('button', { name: 'Portion 1 details' }).click();
  await page.getByLabel('Instructions for portion 1').fill('NO SHRIMP — severe allergy');
  await page.getByRole('checkbox', { name: 'Allergy' }).first().check();
  await page.locator('button:visible', { hasText: 'Create order' }).first().click();
  await page.waitForURL(/\/orders\/[a-f\d]{24}/);
  check(true, 'order created on Atlas through the app');
  check(
    await page
      .getByText(/Allergy: NO SHRIMP/)
      .first()
      .isVisible(),
    'allergy instruction visible on order detail',
  );

  console.log('4. record full payment');
  await page.getByRole('button', { name: 'Full balance' }).click();
  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.getByText('Paid in full').waitFor();
  check(true, 'payment recorded against Atlas');

  console.log('5. kitchen transitions against Atlas');
  await page.goto(`${BASE}/kitchen`);
  await page.getByText('NO SHRIMP — severe allergy').first().waitFor();
  await page.getByRole('button', { name: 'Prepare', exact: true }).first().click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Pack', exact: true }).first().click();
  await page.waitForTimeout(1500);
  check(
    (await page.getByRole('button', { name: 'Prepare', exact: true }).count()) >= 1,
    'independent kitchen states persist on Atlas',
  );

  console.log('6. reports reflect the Atlas receipt');
  await page.goto(`${BASE}/reports`);
  await page.getByText('Receipts by method').waitFor();
  const text = await page.locator('main').innerText();
  check(/\$75\.00/.test(text), 'receipt total visible in reports');

  console.log('7. session persistence and lock');
  await page.goto(`${BASE}/customers`);
  await page.waitForTimeout(1000);
  check(!page.url().includes('/sign-in'), 'session persists across navigation');
  await page.reload();
  await page.waitForTimeout(1000);
  check(!page.url().includes('/sign-in'), 'session survives full page reload');
  await page.getByRole('button', { name: 'Lock device' }).first().click();
  await page.waitForURL(/sign-in/);
  await page.goto(`${BASE}/orders`);
  await page.waitForURL(/sign-in/);
  check(true, 'lock device clears the session and re-protects pages');
} catch (error) {
  failures.push(`crashed: ${error.message}`);
  console.error(error);
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');

  console.log('dropping scratch database…');
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  await client.db(SCRATCH_DB).dropDatabase();
  const opsOrders = await client
    .db(process.env.MONGODB_DB.replace('_e2e_scratch', ''))
    .collection('orders')
    .countDocuments()
    .catch(() => -1);
  console.log(`  info: operational database orders count still ${opsOrders}`);
  await client.close();
}

if (failures.length) {
  console.error(`\nFULL-STACK ATLAS VERIFICATION FAILED: ${failures.length} check(s)`);
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log('\nFULL-STACK ATLAS VERIFICATION PASSED');
