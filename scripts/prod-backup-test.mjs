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
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  acceptDownloads: true,
});
const page = await ctx.newPage();
await page.goto(`${BASE}/sign-in`, { waitUntil: 'domcontentloaded' });
await page.locator('input[type="password"]').fill(env.ACCESS_PASSCODE);
await page.getByRole('button', { name: /Mở khóa/i }).click();
await page.waitForURL(/\/orders/, { timeout: 20000 });
await page.goto(`${BASE}/settings/data`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2000);
const exportBtn = page.getByRole('button', { name: /Xuất bản sao lưu/ }).first();
console.log('export button visible:', await exportBtn.isVisible().catch(() => false));
try {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 45000 }),
    exportBtn.click(),
  ]);
  const path = await download.path();
  const { readFileSync: rf } = await import('node:fs');
  const content = rf(path, 'utf8');
  const data = JSON.parse(content);
  console.log(
    'PASS: backup downloaded — valid JSON, size:',
    Math.round(content.length / 1024) + 'KB',
  );
  console.log('collections in backup:', Object.keys(data).join(', '));
  const orderCount = data.orders?.length ?? data.data?.orders?.length ?? '?';
  console.log('orders in backup:', orderCount);
} catch (e) {
  console.log(
    'page errors:',
    await page.evaluate(() =>
      document.body.innerText.includes('Lỗi') ? 'error visible on page' : 'none',
    ),
  );
  console.log('backup test issue:', String(e).slice(0, 200));
  // maybe it's not a download but a JSON page/blob — screenshot
  await page.screenshot({ path: 'artifacts/prod-backup.png' });
}
await browser.close();
