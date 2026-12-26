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

await page.goto(`${BASE}/sign-in`, { waitUntil: 'domcontentloaded' });
await page.locator('input[type="password"]').fill(env.ACCESS_PASSCODE);
await page.getByRole('button', { name: /Mở khóa/i }).click();
await page.waitForURL(/\/orders/, { timeout: 20000 });

await page.goto(`${BASE}/delivery/history`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
const delBtn = page.getByRole('button', { name: 'Xóa chuyến giao' }).first();
console.log('delete button visible:', await delBtn.isVisible().catch(() => false));
if (await delBtn.isVisible().catch(() => false)) {
  await delBtn.click();
  await page.waitForTimeout(800);
  // second click confirms (two-step inline confirmation)
  await page.getByRole('button', { name: 'Xóa chuyến giao' }).first().click();
  await page.waitForTimeout(2500);
  console.log('trip soft-deleted');
}
// permanent delete from settings/data trip trash
await page.goto(`${BASE}/settings/data`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2000);
await page.screenshot({ path: 'artifacts/prod-trip-trash.png' });
// find the trip trash section: permanent-delete flow per trip row
const permBtns = page.getByRole('button', { name: /Xóa vĩnh viễn/ });
const n = await permBtns.count();
console.log('permanent delete buttons:', n);
// select trip checkbox in trip section if present — trips section is second; check for any checkbox near 'CG-'
const tripRow = page.locator('li', { hasText: 'CG-' }).first();
if (await tripRow.isVisible().catch(() => false)) {
  await tripRow.locator('input[type="checkbox"]').check();
  await page.waitForTimeout(400);
  // the trip section permanent delete button — pick the last one (trips section is after orders)
  await permBtns.last().click();
  await page.waitForTimeout(800);
  const input = page.getByLabel('XÓA VĨNH VIỄN');
  await input.last().fill('XÓA VĨNH VIỄN');
  await page.getByRole('button', { name: 'Xóa vĩnh viễn' }).last().click();
  await page.waitForTimeout(2500);
  console.log('permanent delete submitted');
} else {
  console.log('no CG- row in trip trash — checking state');
  console.log(
    (await page.evaluate(() => document.body.innerText)).replace(/\n+/g, ' | ').slice(0, 500),
  );
}
await page.goto(`${BASE}/settings/data`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
const finalText = await page.evaluate(() => document.body.innerText);
console.log('FINAL: trip still in trash:', finalText.includes('CG-2026'));
await browser.close();
