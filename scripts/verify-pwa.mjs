// PWA verification: manifest validity, service worker lifecycle, offline
// fallback, cache privacy, standalone metadata. Production build required —
// run with an isolated scratch database; never touches real data.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';

import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { chromium } from 'playwright';

const PORT = 3127;
const BASE = `http://localhost:${PORT}`;
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';

const failures = [];
function check(condition, label) {
  if (condition) console.log(`  ok: ${label}`);
  else {
    failures.push(label);
    console.error(`  FAIL: ${label}`);
  }
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: 'pipe' });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('exit', (code) =>
      code === 0 ? resolve(output) : reject(new Error(`${command} failed: ${output.slice(-800)}`)),
    );
  });
}

console.log('icon assets');
for (const [file, minBytes] of [
  ['public/icons/icon-32.png', 500],
  ['public/icons/icon-180.png', 2000],
  ['public/icons/icon-192.png', 2000],
  ['public/icons/icon-512.png', 5000],
  ['public/icons/maskable-192.png', 2000],
  ['public/icons/maskable-512.png', 5000],
]) {
  check(existsSync(file) && statSync(file).size >= minBytes, `${file} exists and is non-trivial`);
}

const replset = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
const env = {
  ...process.env,
  PORT: String(PORT),
  MONGODB_URI: replset.getUri(),
  MONGODB_DB: 'banhcan_pwa',
  SESSION_SECRET: randomBytes(32).toString('base64'),
  ACCESS_PASSCODE: 'pwa-test-passcode',
};
await run('npx', ['tsx', 'scripts/migrate-db.ts'], env);
console.log('building production bundle…');
await run('npx', ['next', 'build'], env);
const server = spawn('npx', ['next', 'start', '-p', String(PORT)], { env, stdio: 'pipe' });
for (let i = 0; i < 90; i++) {
  try {
    const response = await fetch(BASE);
    if (response.status) break;
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 1000));
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();

  console.log('manifest');
  const manifestResponse = await page.goto(`${BASE}/manifest.webmanifest`);
  check(manifestResponse?.ok(), 'manifest served at /manifest.webmanifest');
  const manifest = await manifestResponse.json();
  check(manifest.name === 'Bánh căn Cô My', 'manifest name is Bánh căn Cô My');
  check(manifest.short_name === 'Bánh căn Cô My', 'manifest short_name correct');
  check(manifest.lang === 'vi', 'manifest language is vi');
  check(manifest.display === 'standalone', 'display mode standalone');
  check(manifest.start_url === '/', 'start_url is /');
  check(manifest.scope === '/', 'scope is /');
  check(manifest.id === '/', 'stable application id present');
  check(
    manifest.icons.some((icon) => icon.purpose === 'maskable' && icon.sizes === '512x512'),
    'maskable 512 icon declared',
  );
  check(
    manifest.icons.some((icon) => !icon.purpose && icon.sizes === '192x192'),
    'standard 192 icon declared',
  );

  console.log('html metadata');
  await page.goto(`${BASE}/sign-in`, { waitUntil: 'domcontentloaded' });
  const head = await page.evaluate(() => ({
    title: document.title,
    appleCapable: !!document.querySelector('meta[name="apple-mobile-web-app-capable"]'),
    appleIcon: !!document.querySelector('link[rel="apple-touch-icon"]'),
    manifestLink: !!document.querySelector('link[rel="manifest"]'),
    viewportFit: document.querySelector('meta[name="viewport"]')?.content ?? '',
    themeColor: document.querySelector('meta[name="theme-color"]')?.content ?? '',
    brand: document.body.innerText.includes('Bánh căn Cô My'),
  }));
  check(head.title.includes('Bánh căn Cô My'), `tab title branded (${head.title})`);
  check(head.appleCapable, 'apple-mobile-web-app-capable meta present');
  check(head.appleIcon, 'apple-touch-icon declared');
  check(head.manifestLink, 'manifest linked in head');
  check(head.viewportFit.includes('viewport-fit=cover'), 'viewport-fit=cover for notch safety');
  check(head.themeColor.length > 0, 'theme-color meta present');
  check(head.brand, 'passcode screen shows new brand name');

  console.log('service worker');
  await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
  const swState = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return { registered: false };
    await navigator.serviceWorker.ready;
    return { registered: true, active: !!registration.active, scope: registration.scope };
  });
  check(swState.registered, 'service worker registered');
  check(swState.active, 'service worker activated');

  // Trigger static asset caching, then inspect what the SW stored.
  await page.goto(`${BASE}/icons/icon-192.png`);
  await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const cacheAudit = await page.evaluate(async () => {
    const keys = await caches.keys();
    const entries = [];
    for (const key of keys) {
      const cache = await caches.open(key);
      const requests = await cache.keys();
      for (const request of requests) entries.push(new URL(request.url).pathname);
    }
    return { keys, entries };
  });
  check(
    cacheAudit.entries.every(
      (path) => path.startsWith('/icons/') || path.startsWith('/_next/static/'),
    ),
    `cache holds only static assets (${cacheAudit.entries.length} entries)`,
  );
  check(
    !cacheAudit.entries.some(
      (path) => path.startsWith('/api/') || path.includes('/orders') || path.includes('/customers'),
    ),
    'no sensitive operational data in Cache Storage',
  );

  console.log('offline fallback');
  // Sign in first so we test an authenticated navigation failing offline.
  await page.getByRole('textbox', { name: 'Mật mã' }).fill('pwa-test-passcode');
  await page.getByRole('button', { name: 'Mở khóa' }).click();
  await page.waitForURL(/\/orders/);
  await context.setOffline(true);
  await page.goto(`${BASE}/kitchen`).catch(() => undefined);
  await page.waitForTimeout(1500);
  const offlineText = await page.evaluate(() => document.body?.innerText ?? '');
  check(
    offlineText.includes('Không có kết nối Internet'),
    'offline navigation shows Vietnamese offline state',
  );
  await context.setOffline(false);

  console.log('session behavior in pwa context');
  await page.goto(`${BASE}/orders`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  check(!page.url().includes('/sign-in'), 'session persists after offline recovery');
  const cookies = await context.cookies();
  check(
    cookies.some((cookie) => cookie.name === 'bc_session' && cookie.httpOnly),
    'session cookie still httpOnly',
  );

  console.log('settings page');
  await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const settingsText = await page.evaluate(() => document.body.innerText);
  check(settingsText.includes('Cài đặt ứng dụng'), 'settings shows install section');
  check(
    settingsText.includes('Thêm vào màn hình chính') || settingsText.includes('Cài đặt'),
    'install guidance present in Vietnamese',
  );
} finally {
  await browser.close();
  server.kill();
  await replset.stop();
}

if (failures.length) {
  console.error(`\nPWA VERIFICATION FAILED: ${failures.length} check(s)`);
  failures.forEach((failure) => console.error(` - ${failure}`));
  process.exit(1);
}
console.log('\nPWA VERIFICATION PASSED');
