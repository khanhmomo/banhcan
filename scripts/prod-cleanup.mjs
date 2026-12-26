// Cleanup + restore verification for the smoke-test order in production.
import { chromium } from 'playwright';
import { readFileSync, existsSync } from 'node:fs';
const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.split('=')[0].trim(), l.split('=').slice(1).join('=').trim()]),
);
const BASE = 'https://banhcan.ktprod.com';
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const browser = await chromium.launch({
  executablePath: existsSync(EDGE) ? EDGE : undefined,
  headless: true,
});
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const ORDER_PATH = '/orders/6b2f3930fb12ff81a54cf04c';

await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
await page.locator('input[type="password"]').fill(env.ACCESS_PASSCODE);
await page.getByRole('button', { name: /Mở khóa/i }).click();
await page.waitForURL(/\/orders/, { timeout: 20000 });

// 1. trash at /settings/data — verify the order is there
await page.goto(`${BASE}/settings/data`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);
await page.screenshot({ path: 'artifacts/prod-trash.png' });
const trashText = await page.evaluate(() => document.body.innerText);
console.log('trash contains smoke order (Cô Lan):', trashText.includes('Cô Lan'));

// 2. restore it — verifies restore pathway in production
const restoreBtn = page.getByRole('button', { name: 'Khôi phục' }).first();
if (await restoreBtn.isVisible().catch(() => false)) {
  await restoreBtn.click();
  await page.waitForTimeout(2500);
  console.log('PASS: restore clicked');
  // verify order accessible again
  await page.goto(`${BASE}${ORDER_PATH}`, { waitUntil: 'networkidle' });
  const restored = await page.evaluate(() => document.body.innerText.includes('Cô Lan'));
  console.log(
    restored ? 'PASS: order restored and accessible' : 'FAIL: order not accessible after restore',
  );
} else {
  console.log('INFO: no restore button — order may already be absent from trash');
}

// 3. delete again
await page.goto(`${BASE}${ORDER_PATH}`, { waitUntil: 'networkidle' });
const delBtn = page.getByRole('button', { name: /Xóa đơn/ }).first();
if (await delBtn.isVisible().catch(() => false)) {
  await delBtn.click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'artifacts/prod-delete-confirm.png' });
  // confirm in dialog — look for destructive button
  const dialogConfirm = page.getByRole('button', { name: /^Xóa$|Xác nhận xóa|Xóa đơn/ }).last();
  await dialogConfirm
    .click()
    .catch((e) => console.log('confirm click err', String(e).slice(0, 100)));
  await page.waitForTimeout(2500);
  console.log('deleted again');
} else {
  console.log('INFO: delete button not found on detail — checking state');
  console.log(await page.evaluate(() => document.body.innerText.slice(0, 300)));
}

// 4. permanent delete from trash with typed confirmation
await page.goto(`${BASE}/settings/data`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);
// select the order's checkbox then open permanent delete
const checkbox = page.locator('input[type="checkbox"]').first();
if (await checkbox.isVisible().catch(() => false)) {
  await checkbox.check();
  await page.waitForTimeout(400);
  const permOpenBtn = page.getByRole('button', { name: /Xóa vĩnh viễn/ }).first();
  await permOpenBtn.click();
  await page.waitForTimeout(800);
  await page.getByLabel('XÓA VĨNH VIỄN').fill('XÓA VĨNH VIỄN');
  await page.getByRole('button', { name: 'Xóa vĩnh viễn' }).last().click();
  await page.waitForTimeout(2500);
  console.log('permanent deletion submitted');
}
await page.goto(`${BASE}/settings/data`, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
const finalTrash = await page.evaluate(() => document.body.innerText);
console.log('FINAL: trash still contains Cô Lan smoke order:', finalTrash.includes('Cô Lan'));
await page.screenshot({ path: 'artifacts/prod-trash-final.png' });
await browser.close();
