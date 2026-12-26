// Visual QA: seeds a realistic synthetic dataset into an isolated in-memory
// database, then captures desktop/tablet/mobile screenshots of every page.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = 3124;
const BASE = `http://localhost:${PORT}`;
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const SCREENSHOT_DIR = 'artifacts/screenshots';

async function waitForServer(url, timeoutMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status === 307) return;
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Server did not become ready');
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: 'pipe' });
    let output = '';
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('exit', (code) =>
      code === 0 ? resolve(output) : reject(new Error(`${command} failed: ${output}`)),
    );
  });
}

const replset = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
const env = {
  ...process.env,
  PORT: String(PORT),
  MONGODB_URI: replset.getUri(),
  MONGODB_DB: 'banhcan_visualqa',
  SESSION_SECRET: randomBytes(32).toString('base64'),
  ACCESS_PASSCODE: 'visual-qa-passcode',
};

console.log('migrating…');
await run('npx', ['tsx', 'scripts/migrate-db.ts'], env);
console.log('seeding realistic dataset…');
console.log(
  await run('npx', ['tsx', '--tsconfig', 'tests/tsconfig.json', 'scripts/seed-demo.ts'], env),
);

console.log('starting dev server…');
await run('npx', ['next', 'build']);
const server = spawn('npx', ['next', 'start', '-p', String(PORT)], { env, stdio: 'pipe' });

let browser;
try {
  await waitForServer(`${BASE}/sign-in`);
  browser = existsSync(EDGE)
    ? await chromium.launch({ executablePath: EDGE, headless: true })
    : await chromium.launch({ headless: true });

  mkdirSync(SCREENSHOT_DIR, { recursive: true });

  // Passcode screen, pre-authentication.
  const anon = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const anonPage = await anon.newPage();
  await anonPage.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
  await anonPage.screenshot({ path: `${SCREENSHOT_DIR}/ui-passcode.png` });
  console.log('captured passcode screen');

  // Unlock and reuse the session across viewports.
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await desktop.newPage();
  page.setDefaultTimeout(60000);
  await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
  await page.getByRole('textbox', { name: 'Mật mã' }).fill('visual-qa-passcode');
  await page.getByRole('textbox', { name: 'Tên thiết bị (không bắt buộc)' }).fill('Visual QA');
  await page.getByRole('button', { name: 'Mở khóa' }).click();
  await page.waitForURL(/\/orders/);
  const storageState = await desktop.storageState();

  async function shoot(context, path, name, options = {}) {
    const p = await context.newPage();
    p.setDefaultTimeout(60000);
    await p.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    await p.waitForTimeout(1200);
    await p.screenshot({ path: `${SCREENSHOT_DIR}/${name}`, fullPage: options.fullPage ?? true });
    await p.close();
    console.log(`captured ${name}`);
    return p;
  }

  // Desktop captures — find a rich order detail first.
  await page.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${SCREENSHOT_DIR}/ui-desktop-orders.png`, fullPage: true });
  console.log('captured ui-desktop-orders');

  const orderLink = await page.locator('tbody tr td a').first().getAttribute('href');
  await shoot(desktop, '/orders/new', 'ui-desktop-order-new.png');
  await shoot(desktop, orderLink, 'ui-desktop-order-detail.png');
  await shoot(desktop, '/kitchen', 'ui-desktop-kitchen.png');
  await shoot(desktop, '/delivery', 'ui-desktop-delivery.png');
  await shoot(desktop, '/reports', 'ui-desktop-reports.png');
  await shoot(desktop, '/customers', 'ui-desktop-customers.png');
  await shoot(desktop, '/orders?date=2099-01-01', 'ui-desktop-orders-empty.png');

  // Tablet captures.
  const tablet = await browser.newContext({ viewport: { width: 834, height: 1112 }, storageState });
  await shoot(tablet, '/kitchen', 'ui-tablet-kitchen.png');
  await shoot(tablet, '/orders', 'ui-tablet-orders.png');
  await tablet.close();

  // Mobile captures — viewport-sized (not full-page) to verify fixed chrome behavior.
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    storageState,
    isMobile: true,
    hasTouch: true,
  });
  await shoot(mobile, '/orders', 'ui-mobile-orders.png', { fullPage: false });
  await shoot(mobile, '/orders/new', 'ui-mobile-order-new.png', { fullPage: false });
  await shoot(mobile, orderLink, 'ui-mobile-order-detail.png', { fullPage: false });
  await shoot(mobile, '/kitchen', 'ui-mobile-kitchen.png', { fullPage: false });
  await shoot(mobile, '/delivery', 'ui-mobile-delivery.png', { fullPage: false });
  await shoot(mobile, '/reports', 'ui-mobile-reports.png', { fullPage: false });
  await shoot(mobile, '/settings', 'ui-mobile-settings.png', { fullPage: false });
  await shoot(desktop, '/settings', 'ui-desktop-settings.png');
  await shoot(desktop, '/settings/data', 'ui-desktop-data-management.png');
  await shoot(desktop, '/delivery/history', 'ui-desktop-trip-history.png');

  // Obstruction check: scroll to the end of the orders list and verify the last
  // row is fully visible above the fixed bottom navigation.
  const qaPage = await mobile.newPage();
  await qaPage.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
  await qaPage.waitForTimeout(1000);
  await qaPage.evaluate(() => {
    const main = document.querySelector('main');
    if (main) main.scrollTo(0, main.scrollHeight);
    window.scrollTo(0, document.body.scrollHeight);
  });
  await qaPage.waitForTimeout(800);
  const obstruction = await qaPage.evaluate(() => {
    const rows = [...document.querySelectorAll('main a')].filter((el) =>
      el.getAttribute('href')?.startsWith('/orders/'),
    );
    const last = rows.at(-1);
    if (!last) return { ok: false, reason: 'no order rows found' };
    const rect = last.getBoundingClientRect();
    // Language-independent: the mobile bottom nav is the visible nav at the
    // bottom half of the viewport (in-flow in the constrained shell layout).
    const navs = [...document.querySelectorAll('nav')].filter(
      (el) => el.getBoundingClientRect().height > 0 && el.closest('aside') == null,
    );
    const nav = navs.find((el) => el.getBoundingClientRect().top > window.innerHeight / 2);
    const navTop = nav ? nav.getBoundingClientRect().top : window.innerHeight;
    return {
      ok: rect.bottom <= navTop + 1,
      rowBottom: rect.bottom,
      navTop,
      viewport: window.innerHeight,
    };
  });
  console.log(
    obstruction.ok
      ? `  ok: final order row fully visible above bottom nav (row bottom ${Math.round(obstruction.rowBottom)}, nav top ${Math.round(obstruction.navTop)})`
      : `  FAIL: final order row obstructed — bottom ${Math.round(obstruction.rowBottom)} vs nav top ${Math.round(obstruction.navTop)}`,
  );
  if (!obstruction.ok) process.exitCode = 1;
  await qaPage.screenshot({ path: `${SCREENSHOT_DIR}/ui-mobile-orders-scrolled.png` });
  await qaPage.close();

  // Horizontal overflow check: no page may scroll sideways or clip content
  // beyond the viewport edge (Vietnamese labels are longer than English).
  for (const path of ['/orders', '/delivery', '/kitchen', '/reports']) {
    const overflowPage = await mobile.newPage();
    await overflowPage.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    await overflowPage.waitForTimeout(800);
    const overflow = await overflowPage.evaluate(() => {
      const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
      const clipped = [...document.querySelectorAll('main span, main p, main a, main button')]
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          // ignore elements inside intentionally scrollable containers
          let cur = el.parentElement;
          while (cur) {
            if (
              getComputedStyle(cur).overflowX === 'auto' ||
              getComputedStyle(cur).overflowX === 'scroll'
            )
              return false;
            cur = cur.parentElement;
          }
          return (
            rect.width > 2 && rect.right > window.innerWidth + 1 && style.overflow !== 'hidden'
          );
        })
        .slice(0, 5)
        .map((el) => (el.textContent || '').trim().slice(0, 40));
      return { docOverflow, clipped };
    });
    const clean = overflow.docOverflow <= 0 && overflow.clipped.length === 0;
    console.log(
      clean
        ? `  ok: no horizontal overflow on mobile ${path}`
        : `  FAIL: horizontal overflow on mobile ${path} — doc +${overflow.docOverflow}px, clipped: ${overflow.clipped.join(' | ')}`,
    );
    if (!clean) process.exitCode = 1;
    await overflowPage.close();
  }

  // Small Android viewport spot check.
  const android = await browser.newContext({
    viewport: { width: 360, height: 640 },
    storageState,
    isMobile: true,
    hasTouch: true,
  });
  await shoot(android, '/orders', 'ui-android-small-orders.png', { fullPage: false });
  await shoot(android, '/kitchen', 'ui-android-small-kitchen.png', { fullPage: false });
  await android.close();

  // Tablet landscape.
  const tabletLandscape = await browser.newContext({
    viewport: { width: 1112, height: 834 },
    storageState,
  });
  await shoot(tabletLandscape, '/kitchen', 'ui-tablet-landscape-kitchen.png', { fullPage: false });
  await tabletLandscape.close();

  await mobile.close();
  await desktop.close();
  await anon.close();

  console.log('visual QA captures complete');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
  await replset.stop();
}
