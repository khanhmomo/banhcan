// Proper cleanup of test trip CG-20261225-02: cancel with correct two-step
// confirmation, verify release in DB, delete trip, permanent delete.
import { chromium } from 'playwright';
import { readFileSync, existsSync } from 'node:fs';
import { MongoClient } from 'mongodb';
const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.split('=')[0].trim(), l.split('=').slice(1).join('=').trim()]),
);
const BASE = 'https://banhcan.ktprod.com';
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';

async function dbState() {
  const client = new MongoClient(env.MONGODB_URI);
  await client.connect();
  const db = client.db(env.MONGODB_DB);
  const trips = await db.collection('trips').find({}).toArray();
  const orders = await db.collection('orders').find({}).toArray();
  await client.close();
  return {
    trips: trips.map((t) => `${t.tripNumber}:${t.status}${t.deletedAt ? '/deleted' : ''}`),
    assigned: orders.filter((o) => o.state === 'assigned').length,
    open: orders.filter((o) => o.state === 'open').length,
  };
}

const browser = await chromium.launch({ executablePath: existsSync(EDGE) ? EDGE : undefined, headless: true });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await page.goto(`${BASE}/sign-in`, { waitUntil: 'domcontentloaded' });
await page.locator('input[type="password"]').fill(env.ACCESS_PASSCODE);
await page.getByRole('button', { name: /Mở khóa/i }).click();
await page.waitForURL(/\/orders/, { timeout: 20000 });

console.log('before:', JSON.stringify(await dbState()));

await page.goto(`${BASE}/delivery/trip`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
// step 1: reveal confirmation
await page.getByRole('button', { name: 'Hủy chuyến giao', exact: true }).first().click();
await page.waitForTimeout(800);
// step 2: confirm with the exact action label
await page.getByRole('button', { name: 'Xác nhận hủy chuyến', exact: true }).click();
await page.waitForTimeout(4000);
console.log('after cancel:', JSON.stringify(await dbState()));
await page.screenshot({ path: 'artifacts/prod-trip-canceled.png' });

// delete canceled trip in history
await page.goto(`${BASE}/delivery/history`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
const delBtn = page.getByRole('button', { name: 'Xóa chuyến giao', exact: true }).first();
if (await delBtn.isVisible().catch(() => false)) {
  await delBtn.click();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Xóa chuyến giao', exact: true }).first().click();
  await page.waitForTimeout(3000);
  console.log('after soft-delete:', JSON.stringify(await dbState()));
} else {
  console.log('no delete button — trip state may differ');
  await page.screenshot({ path: 'artifacts/prod-history-debug.png' });
}

// permanent delete from trash
await page.goto(`${BASE}/settings/data`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2000);
const tripRow = page.locator('li', { hasText: 'CG-' }).first();
if (await tripRow.isVisible().catch(() => false)) {
  await tripRow.locator('input[type="checkbox"]').check();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /Xóa vĩnh viễn/ }).last().click();
  await page.waitForTimeout(800);
  await page.getByLabel('XÓA VĨNH VIỄN').last().fill('XÓA VĨNH VIỄN');
  await page.getByRole('button', { name: 'Xóa vĩnh viễn', exact: true }).last().click();
  await page.waitForTimeout(3000);
}
console.log('FINAL:', JSON.stringify(await dbState()));
await browser.close();
