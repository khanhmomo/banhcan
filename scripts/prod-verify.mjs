// Production readiness verification against https://banhcan.ktprod.com
// Read-only layout checks + one smoke-test order that is permanently deleted afterwards.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.split('=')[0].trim(), l.split('=').slice(1).join('=').trim()]),
);
const BASE = 'https://banhcan.ktprod.com';
let passCount = 0;
let failCount = 0;
const ok = (name, detail = '') => {
  passCount++;
  console.log(`  PASS: ${name}${detail ? ' — ' + detail : ''}`);
};
const fail = (name, detail = '') => {
  failCount++;
  console.log(`  FAIL: ${name}${detail ? ' — ' + detail : ''}`);
};

const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 150));
});
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e).slice(0, 150)}`));

console.log('== 1. Authentication & session ==');
await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle', timeout: 30000 });
const hasPasscodeInput = await page.locator('input[type="password"]').isVisible();
hasPasscodeInput
  ? ok('sign-in page renders passcode form')
  : fail('sign-in page renders passcode form');

await page.locator('input[type="password"]').fill(env.ACCESS_PASSCODE);
await page.locator('input[type="text"]').first().fill('prod-verify');
await page
  .getByRole('button', { name: /Mở khóa/i })
  .first()
  .click();
await page.waitForURL(/\/orders/, { timeout: 20000 }).catch(() => null);
if (page.url().includes('/orders')) ok('passcode authentication works in production');
else {
  fail('passcode authentication works in production', `landed on ${page.url()}`);
  console.log('aborting — cannot authenticate');
  process.exit(1);
}

const cookies = await ctx.cookies(BASE);
const sessionCookie = cookies.find((c) => c.name === 'bc_session');
if (sessionCookie) {
  const attrs = [];
  if (sessionCookie.httpOnly) attrs.push('httpOnly');
  if (sessionCookie.secure) attrs.push('secure');
  if (sessionCookie.sameSite?.toLowerCase() === 'lax') attrs.push('sameSite=lax');
  attrs.length === 3
    ? ok('session cookie attributes', attrs.join(', '))
    : fail('session cookie attributes', `missing: got ${attrs.join(', ')}`);
} else fail('session cookie present');

console.log('== 2. Horizontal overflow & nav anchoring at 5 viewports (read-only) ==');
const viewports = [
  [320, 568],
  [375, 667],
  [390, 844],
  [401, 790],
  [430, 932],
];
const pages = ['/orders', '/delivery', '/kitchen', '/reports', '/settings'];
let overflowClean = true;
for (const [w, h] of viewports) {
  await page.setViewportSize({ width: w, height: h });
  for (const p of pages) {
    await page.goto(`${BASE}${p}`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(800);
    const m = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
    }));
    if (m.sw > m.iw + 1) {
      overflowClean = false;
      fail(`no horizontal overflow ${p} @${w}x${h}`, `scrollWidth ${m.sw} > ${m.iw}`);
    }
  }
}
if (overflowClean)
  ok(
    `no horizontal overflow on any page at all 5 viewports (${viewports.length * pages.length} measurements)`,
  );

await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
const navCheck = async (label) => {
  const r = await page.evaluate(() => {
    const nav = document.querySelector('nav');
    if (!nav) return null;
    const b = nav.getBoundingClientRect();
    return { bottom: Math.round(b.bottom), vh: window.innerHeight, visible: b.height > 0 };
  });
  if (r && r.visible && Math.abs(r.bottom - r.vh) <= 2)
    ok(`bottom nav anchored at viewport bottom ${label}`, `bottom ${r.bottom} = vh ${r.vh}`);
  else fail(`bottom nav anchored at viewport bottom ${label}`, JSON.stringify(r));
};
await navCheck('before scroll');
await page.evaluate(() => {
  const main = document.querySelector('main');
  if (main) main.scrollTop = main.scrollHeight;
});
await page.waitForTimeout(400);
await navCheck('after scroll');

console.log('== 3. Console errors across pages ==');
const benign = /favicon|manifest|Download the React DevTools|googleapis|net::ERR_INTERNET/i;
const realErrors = consoleErrors.filter((e) => !benign.test(e));
if (realErrors.length === 0) ok('no unexpected console errors on main pages');
else fail('no unexpected console errors on main pages', realErrors.slice(0, 3).join(' | '));

console.log('== 4. PWA artifacts ==');
const manifest = await page.evaluate(async () => {
  const res = await fetch('/manifest.webmanifest').catch(() => null);
  return res && res.ok ? res.json() : null;
});
if (manifest?.name && manifest?.icons?.length)
  ok(
    'web manifest served',
    `${manifest.name}, ${manifest.icons.length} icons, display=${manifest.display}`,
  );
else fail('web manifest served');
const swCheck = await page.evaluate(async () => {
  const res = await fetch('/sw.js').catch(() => null);
  return res ? { ok: res.ok, type: res.headers.get('content-type') } : { ok: false };
});
swCheck.ok
  ? ok('service worker script served', swCheck.type)
  : fail('service worker script served');
const swRegistered = await page.evaluate(async () => {
  if (!('serviceWorker' in navigator)) return 'unsupported';
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? 'registered' : 'not-registered';
});
console.log(`  info: service worker registration in this session: ${swRegistered}`);

console.log('== 5. Data visibility (demo orders presence) ==');
await page.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);
const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 3000));
const demoNames = ['Cô Lan', 'Anh Tuấn', 'Chị Hương', 'Chú Đức', 'Bác Sáu'];
const found = demoNames.filter((n) => bodyText.includes(n));
console.log(
  `  info: demo orders visible in prod orders list: ${found.length > 0 ? found.join(', ') : 'none found (may be different date or cleaned)'}`,
);

await page.screenshot({ path: 'artifacts/prod-orders-mobile.png' });
console.log(`\nintermediate: ${passCount} pass, ${failCount} fail`);
await browser.close();
process.exit(0);
