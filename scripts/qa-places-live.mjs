// Live test of the migrated Places autocomplete on localhost:3000 (real key).
import { launchBrowser } from './qa-lib.mjs';
import { readFileSync } from 'node:fs';

const envFile = Object.fromEntries(
  readFileSync('.env.local', 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.split('=')[0].trim(), l.split('=').slice(1).join('=').trim()]),
);
const passcode = process.env.QA_PASSCODE ?? envFile.ACCESS_PASSCODE ?? 'qa-passcode';
const base = process.env.QA_BASE ?? 'http://localhost:3000';
const browser = await launchBrowser();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();

const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => consoleErrors.push(String(err)));

await page.goto(base);
await page.fill('input[type="password"], input[type="text"]', passcode);
await page.keyboard.press('Enter');
await page.waitForTimeout(2500);

await page.goto(`${base}/settings`);
await page.waitForTimeout(2500);
const input = page.getByPlaceholder(/Ví dụ: 12345/);
console.log('input visible:', await input.isVisible());
await input.click();
await input.pressSequentially('11700 Bellaire', { delay: 90 });
await page.waitForTimeout(3000);
const count = await page.locator('[role="listbox"] li').count();
console.log('suggestions shown:', count);
if (count > 0) {
  console.log('first suggestion:', await page.locator('[role="listbox"] li').first().innerText());
}
await page.screenshot({ path: 'artifacts/qa-places-live.png' });

// order form consistency check
await page.goto(`${base}/orders/new`);
await page.waitForTimeout(2500);
consoleErrors.length = 0;
const addressInput = page.locator('#delivery-address');
if (await addressInput.isVisible().catch(() => false)) {
  await addressInput.click();
  await addressInput.pressSequentially('9111 Bellaire', { delay: 90 });
  await page.waitForTimeout(3000);
  const orderSuggestions = await page.locator('#delivery-address-suggestions li').count();
  console.log('order-form suggestion rows:', orderSuggestions);
  await page.screenshot({ path: 'artifacts/qa-places-order.png' });
} else {
  console.log('order form requires customer selection first — skipped direct input test');
}

const legacy = consoleErrors.filter((line) => /LegacyApiNotActivated|GetPredictionsJson/i.test(line));
const mapsErrors = consoleErrors.filter((line) => /google|maps|places/i.test(line));
console.log('legacy API errors:', legacy.length);
console.log('maps-related console errors:', mapsErrors.length, mapsErrors.slice(0, 2));
console.log('all console errors:', consoleErrors.length);
await browser.close();
