// Verify stop ETAs render in Houston time after the timezone fix deployment.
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
await page.waitForTimeout(2500);
await page.locator('input[type="password"]').click();
await page.locator('input[type="password"]').pressSequentially(env.ACCESS_PASSCODE, { delay: 30 });
await page.waitForTimeout(500);
await page.getByRole('button', { name: /Mở khóa/i }).click();
await page.waitForURL(/\/orders/, { timeout: 20000 });
await page.goto(`${BASE}/delivery`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
const checkboxes = page.locator('input[type="checkbox"]:visible');
if ((await checkboxes.count()) > 0) {
  await page.screenshot({ path: 'artifacts/prod-delivery-debug.png' });
  console.log(
    'delivery text:',
    (await page.evaluate(() => document.body.innerText)).replace(/\n+/g, ' | ').slice(0, 300),
  );
  await checkboxes.first().check();
  await page
    .getByRole('button', { name: /Lên lộ trình/ })
    .first()
    .click();
  await page.waitForURL(/\/delivery\/plan/, { timeout: 30000 });
  await page.waitForTimeout(3500);
  const text = await page.evaluate(() => document.body.innerText);
  const eta = text.match(/~(\d{2}):(\d{2})/);
  const houstonNow = new Date().toLocaleTimeString('en-US', {
    timeZone: 'America/Chicago',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  console.log('Houston time now:', houstonNow);
  console.log('first stop ETA in plan:', eta?.[0] ?? 'none');
  if (eta) {
    const etaMinutes = parseInt(eta[1]) * 60 + parseInt(eta[2]);
    const [hh, mm] = houstonNow.split(':').map(Number);
    const nowMinutes = hh * 60 + mm;
    const diff = etaMinutes - nowMinutes;
    console.log(
      'ETA delta from now:',
      diff,
      'minutes',
      diff > 0 && diff < 120 ? '— PASS: plausible Houston-time ETA' : '— FAIL: implausible',
    );
  }
  await page.screenshot({ path: 'artifacts/prod-plan-tz-fixed.png' });
}
await browser.close();
