// Final production verification: component-level scan on live site.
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
const boot = await browser.newContext();
const bp = await boot.newPage();
await bp.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
await bp.waitForTimeout(1200);
await bp.locator('input[type="password"]').fill(env.ACCESS_PASSCODE);
await bp.getByRole('button', { name: 'Mở khóa' }).click();
await bp.waitForURL(/\/orders/, { timeout: 30000 });
await bp.waitForTimeout(1500);
const storageState = await boot.storageState();
await boot.close();

const scanScript = () => {
  const vw = window.innerWidth;
  const offenders = [];
  document.querySelectorAll('main *').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width >= 3 && r.height >= 2 && (r.right > vw + 1 || r.left < -1)) {
      const cs = getComputedStyle(el);
      if (cs.visibility !== 'hidden' && cs.display !== 'none') {
        offenders.push(
          `${el.tagName.toLowerCase()}.${(el.className?.toString() ?? '').slice(0, 40)} "${(el.textContent ?? '').trim().slice(0, 30)}"`,
        );
      }
    }
  });
  return [...new Set(offenders)].slice(0, 4);
};

let totalFail = 0;
for (const [w, h] of [
  [320, 568],
  [401, 790],
]) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    storageState,
    isMobile: true,
    hasTouch: true,
  });
  for (const path of [
    '/orders',
    '/kitchen',
    '/delivery',
    '/reports',
    '/customers',
    '/locations',
    '/settings',
  ]) {
    const page = await ctx.newPage();
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    const offenders = await page.evaluate(scanScript);
    await page.evaluate(() => {
      const m = document.querySelector('main');
      if (m) m.scrollTop = m.scrollHeight;
    });
    await page.waitForTimeout(500);
    const scrolled = await page.evaluate(scanScript);
    const n = offenders.length + scrolled.length;
    if (n > 0) totalFail += 1;
    console.log(
      `${path} @${w}x${h}: offenders=${n}${n ? ' ' + JSON.stringify([...offenders, ...scrolled].slice(0, 2)) : ''}`,
    );
    await page.close();
  }
  await ctx.close();
}
console.log(
  totalFail === 0
    ? 'PRODUCTION CLEAN — all pages conform at both viewports'
    : `${totalFail} page-viewports with offenders`,
);
await browser.close();
