import { chromium } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';
const BASE = 'https://banhcan.ktprod.com';
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const env = {};
for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m) env[m[1]] = m[2];
}
const browser = await chromium.launch({
  executablePath: existsSync(EDGE) ? EDGE : undefined,
  headless: true,
});
const page = await (await browser.newContext()).newPage();
await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
await page.locator('input[type="password"]').fill(env.ACCESS_PASSCODE);
await page.getByRole('button', { name: 'Mở khóa' }).click();
await page.waitForURL(/\/orders/, { timeout: 30000 });
await page.waitForTimeout(1500);
const href = await page
  .locator('a[href*="/orders/"]')
  .evaluateAll((els) =>
    els.map((e) => e.getAttribute('href')).find((h) => /\/orders\/[a-f0-9]{24}$/.test(h ?? '')),
  );
if (href) {
  await page.goto(`${BASE}${href}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const text = await page.evaluate(() => document.querySelector('main').innerText);
  console.log('Party Tray present:', text.includes('Party Tray'));
  console.log('English legacy present:', /Party Tray|Individual Portion/.test(text));
}
await browser.close();
