// Shared QA helpers: robust sign-in + order harvest with retry.
import { chromium } from 'playwright';
import { MongoClient } from 'mongodb';
import { existsSync } from 'node:fs';

export const BASE = 'http://localhost:3199';
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';

export async function launchBrowser() {
  return chromium.launch({ executablePath: existsSync(EDGE) ? EDGE : undefined, headless: true });
}

export async function signIn(browser, passcode = 'qa-passcode') {
  const boot = await browser.newContext();
  const bp = await boot.newPage();
  await bp.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
  await bp.waitForTimeout(1200);
  await bp.getByRole('textbox', { name: 'Mật mã' }).fill(passcode);
  await bp.getByRole('button', { name: 'Mở khóa' }).click();
  await bp.waitForURL(/\/orders/, { timeout: 30000 });
  // session propagation race: first render can still be the unlock screen —
  // reload until authenticated content actually renders.
  for (let i = 0; i < 10; i += 1) {
    await bp.waitForTimeout(700);
    const html = await bp.content();
    if (!html.includes('Mở khóa') || html.includes('/orders/')) break;
    await bp.reload({ waitUntil: 'networkidle' });
  }
  const storageState = await boot.storageState();
  return { boot, bp, storageState };
}

export async function harvestOrdersFromDb(replsetUri) {
  const client = new MongoClient(replsetUri);
  await client.connect();
  const ids = await client
    .db('banhcan_qaenv')
    .collection('orders')
    .find({ state: { $ne: 'canceled' } })
    .project({ _id: 1 })
    .limit(12)
    .toArray();
  await client.close();
  return ids.map((d) => `/orders/${d._id.toHexString()}`);
}

export async function harvestOrders(bp) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await bp.goto(`${BASE}/orders?date=2026-12-25`, { waitUntil: 'networkidle' });
    await bp.waitForTimeout(1000);
    const links = await bp
      .locator('a[href*="/orders/"]')
      .evaluateAll((els) => [
        ...new Set(
          els
            .map((e) => e.getAttribute('href'))
            .filter((h) => /\/orders\/[a-f0-9]{24}$/.test(h ?? '')),
        ),
      ]);
    if (links.length) return links;
    await bp.waitForTimeout(800);
  }
  return [];
}
