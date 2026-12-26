// Mobile UX regression harness: seeds a realistic stress dataset into an
// isolated in-memory database, then verifies actual viewport behavior —
// horizontal overflow, bottom-navigation anchoring, Driver Mode action
// accessibility, payment sheet usability, and scroll reset — across the
// required range of phone viewport sizes.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';

import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { chromium } from 'playwright';

const PORT = 3127;
const BASE = `http://localhost:${PORT}`;
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const SCREENSHOT_DIR = 'artifacts/screenshots';

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`  ${ok ? 'ok:' : 'FAIL:'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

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
      code === 0 ? resolve(output) : reject(new Error(`${command} failed: ${output.slice(-2000)}`)),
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
  MONGODB_DB: 'banhcan_mobileqa',
  SESSION_SECRET: randomBytes(32).toString('base64'),
  ACCESS_PASSCODE: 'mobile-qa-passcode',
  ROUTING_PROVIDER: 'fake',
  APP_TIME_ZONE: 'America/Chicago',
};

console.log('migrating…');
await run('npx', ['tsx', 'scripts/migrate-db.ts'], env);
console.log('seeding stress dataset…');
await run('npx', ['tsx', '--tsconfig', 'tests/tsconfig.json', 'scripts/seed-demo.ts'], env);

// Configure origin + create an active trip with the stress orders through the
// service layer, so Driver Mode can be exercised immediately.
console.log('preparing active trip…');
const prepEnv = { ...env };
const prep = spawn(
  'npx',
  ['tsx', '--tsconfig', 'tests/tsconfig.json', 'scripts/mobile-qa-prep.ts'],
  { env: prepEnv, stdio: 'pipe' },
);
let prepOut = '';
prep.stdout.on('data', (d) => (prepOut += d));
prep.stderr.on('data', (d) => (prepOut += d));
await new Promise((resolve) => prep.on('exit', resolve));
console.log(prepOut.trim().split('\n').slice(-3).join('\n'));

console.log(
  'building (production mode — dev mode is unavailable while a dev\n// server is running, and production rendering is what ships)…',
);
await run('npx', ['next', 'build'], env);
console.log('starting server…');
const server = spawn('npx', ['next', 'start', '-p', String(PORT)], { env, stdio: 'pipe' });
server.stdout.on('data', () => {});
server.stderr.on('data', () => {});

let browser;
try {
  await waitForServer(`${BASE}/sign-in`);
  browser = existsSync(EDGE)
    ? await chromium.launch({ executablePath: EDGE, headless: true })
    : await chromium.launch({ headless: true });
  mkdirSync(SCREENSHOT_DIR, { recursive: true });

  // Unlock once; reuse the session across viewports.
  const bootstrap = await browser.newContext();
  const bootPage = await bootstrap.newPage();
  bootPage.setDefaultTimeout(60000);
  await bootPage.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
  await bootPage.getByRole('textbox', { name: 'Mật mã' }).fill('mobile-qa-passcode');
  await bootPage.getByRole('textbox', { name: 'Tên thiết bị (không bắt buộc)' }).fill('Mobile QA');
  await bootPage.getByRole('button', { name: 'Mở khóa' }).click();
  await bootPage.waitForURL(/\/orders/);
  const storageState = await bootstrap.storageState();
  await bootstrap.close();

  const PAGES = [
    '/orders',
    '/orders/new',
    '/customers',
    '/kitchen',
    '/delivery',
    '/reports',
    '/locations',
    '/settings',
    '/settings/data',
    '/delivery/history',
  ];

  const VIEWPORTS = [
    { width: 320, height: 568, name: '320x568' },
    { width: 375, height: 667, name: '375x667' },
    { width: 390, height: 844, name: '390x844' },
    { width: 401, height: 790, name: '401x790' },
    { width: 430, height: 932, name: '430x932' },
  ];

  // ---------- 1. horizontal overflow + raw-URL scan across all pages ----------
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      storageState,
      isMobile: true,
      hasTouch: true,
    });
    for (const path of PAGES) {
      const page = await context.newPage();
      page.setDefaultTimeout(60000);
      await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(700);
      const result = await page.evaluate(() => {
        const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
        const bodyOverflow = document.body.scrollWidth - window.innerWidth;
        // Component-level methodology: measure actual bounding rectangles.
        // Ancestor overflow clipping is NOT a reason to exclude an element —
        // clipping is exactly what conceals broken layouts from users, and the
        // main scroll container computes overflow-x:auto per CSS spec, which
        // would otherwise exempt every single element (false negatives).
        // Only the explicitly intended horizontal scrolling components below
        // are exempted — and only when the scroller itself fits the viewport,
        // so its content remains reachable by local scrolling.
        const INTENTIONAL_SCROLLERS = '[data-qa-scroller], .route-stop-strip';
        function insideIntentionalScroller(el) {
          const scroller = el.closest(INTENTIONAL_SCROLLERS);
          if (!scroller) return false;
          const sr = scroller.getBoundingClientRect();
          return sr.right <= window.innerWidth + 1 && sr.left >= -1;
        }
        const offenders = [...document.querySelectorAll('main *')]
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            if (rect.width < 3 || rect.height < 2) return false;
            if (rect.right <= window.innerWidth + 1 && rect.left >= -1) return false;
            const style = getComputedStyle(el);
            if (style.visibility === 'hidden' || style.display === 'none') return false;
            if (insideIntentionalScroller(el)) return false;
            return true;
          })
          .slice(0, 4)
          .map(
            (el) =>
              `${el.tagName.toLowerCase()}.${(el.className || '').toString().slice(0, 40)}: ${(el.textContent || '').trim().slice(0, 40)}`,
          );
        // raw google maps urls rendered as visible text
        const rawUrls = [...document.querySelectorAll('main *')]
          .filter((el) => {
            if (el.children.length > 0) return false;
            if (el.closest('script, style, template')) return false;
            if (el.getBoundingClientRect().height === 0) return false;
            const text = el.textContent ?? '';
            return /https?:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl)/i.test(
              text.trim(),
            );
          })
          .slice(0, 3)
          .map((el) => (el.textContent || '').trim().slice(0, 60));
        return { docOverflow, bodyOverflow, offenders, rawUrls };
      });
      // re-scan in the fully-scrolled state: end-of-list content, sticky action
      // bars and expanded content must conform too
      await page.evaluate(() => {
        const m = document.querySelector('main');
        if (m) m.scrollTop = m.scrollHeight;
        window.scrollTo(0, document.body.scrollHeight);
      });
      await page.waitForTimeout(400);
      const scrolled = await page.evaluate(() => {
        const vw = window.innerWidth;
        let count = 0;
        const sample = [];
        document.querySelectorAll('main *').forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width >= 3 && r.height >= 2 && (r.right > vw + 1 || r.left < -1)) {
            const style = getComputedStyle(el);
            if (style.visibility !== 'hidden' && style.display !== 'none') {
              count += 1;
              if (sample.length < 2) {
                sample.push(
                  `${el.tagName.toLowerCase()}.${(el.className || '').toString().slice(0, 40)}`,
                );
              }
            }
          }
        });
        return { count, sample };
      });
      result.offenders = [
        ...result.offenders,
        ...scrolled.sample.map((s) => `scrolled:${s}`),
      ].slice(0, 4);
      result.scrolledCount = scrolled.count;
      const overflowPx = Math.max(result.docOverflow, result.bodyOverflow);
      check(
        `${viewport.name} ${path}: no horizontal overflow`,
        overflowPx <= 0 && result.offenders.length === 0 && result.scrolledCount === 0,
        overflowPx > 0
          ? `doc +${overflowPx}px; offenders: ${result.offenders.join(' | ')}`
          : result.offenders.join(' | '),
      );
      check(
        `${viewport.name} ${path}: no raw Maps URLs rendered`,
        result.rawUrls.length === 0,
        result.rawUrls.join(' | '),
      );
      await page.close();
    }
    await context.close();
  }

  // ---------- 2. bottom navigation anchoring ----------
  for (const viewport of [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[3]]) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      storageState,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    await page.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);

    const navMetrics = () =>
      page.evaluate(() => {
        const navs = [...document.querySelectorAll('nav')].filter(
          (el) => el.getBoundingClientRect().height > 0 && el.closest('aside') == null,
        );
        const nav = navs.find((el) => el.getBoundingClientRect().top > window.innerHeight / 2);
        if (!nav) return { found: false };
        const rect = nav.getBoundingClientRect();
        return { found: true, bottom: rect.bottom, top: rect.top, viewport: window.innerHeight };
      });

    const before = await navMetrics();
    check(
      `${viewport.name} bottom nav anchored at viewport bottom before scrolling`,
      before.found && Math.abs(before.bottom - before.viewport) <= 1.5,
      before.found
        ? `bottom ${Math.round(before.bottom)} vs viewport ${before.viewport}`
        : 'nav not found',
    );

    // scroll the content region to the end
    await page.evaluate(() => {
      const main = document.querySelector('main');
      if (main) main.scrollTo(0, main.scrollHeight);
      window.scrollTo(0, document.body.scrollHeight);
    });
    await page.waitForTimeout(500);

    const after = await navMetrics();
    check(
      `${viewport.name} bottom nav remains at viewport bottom after scrolling`,
      after.found && Math.abs(after.bottom - after.viewport) <= 1.5,
      after.found
        ? `bottom ${Math.round(after.bottom)} vs viewport ${after.viewport}`
        : 'nav not found',
    );

    // last content row reachable above nav
    const reach = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('main a')].filter((el) =>
        el.getAttribute('href')?.startsWith('/orders/'),
      );
      const last = rows.at(-1);
      if (!last) return { ok: false, reason: 'no rows' };
      const navs = [...document.querySelectorAll('nav')].filter(
        (el) => el.getBoundingClientRect().height > 0 && el.closest('aside') == null,
      );
      const nav = navs.find((el) => el.getBoundingClientRect().top > window.innerHeight / 2);
      const navTop = nav ? nav.getBoundingClientRect().top : window.innerHeight;
      const rect = last.getBoundingClientRect();
      return { ok: rect.bottom <= navTop + 1, rowBottom: rect.bottom, navTop };
    });
    check(
      `${viewport.name} final order row fully reachable above bottom nav`,
      reach.ok,
      reach.reason ??
        `row bottom ${Math.round(reach.rowBottom ?? 0)} vs nav top ${Math.round(reach.navTop ?? 0)}`,
    );
    await context.close();
  }

  // ---------- 3. Driver Mode ----------
  for (const viewport of [VIEWPORTS[0], VIEWPORTS[2]]) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      storageState,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    await page.goto(`${BASE}/delivery/trip`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);

    const chrome = await page.evaluate(() => {
      // the app bottom nav must be hidden in driver mode: the only visible
      // nav elements are inside the driver interface itself (there are none).
      const appNavs = [...document.querySelectorAll('nav')].filter(
        (el) => el.getBoundingClientRect().height > 0,
      );
      const confirm = [...document.querySelectorAll('button')].find((el) =>
        el.textContent?.includes('Xác nhận đã giao'),
      );
      const rect = confirm?.getBoundingClientRect();
      const rawUrl = [...document.querySelectorAll('body *')].some(
        (el) =>
          el.children.length === 0 &&
          !el.closest('script, style, template') &&
          el.getBoundingClientRect().height > 0 &&
          /https?:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.app\.goo\.gl)/i.test(
            (el.textContent ?? '').trim(),
          ),
      );
      return {
        navCount: appNavs.length,
        confirmVisible: Boolean(
          rect && rect.top >= 0 && rect.bottom <= window.innerHeight + 1 && rect.height > 0,
        ),
        confirmBottom: rect?.bottom ?? 0,
        viewport: window.innerHeight,
        rawUrl,
        docOverflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    check(
      `${viewport.name} driver mode: app bottom nav hidden`,
      chrome.navCount === 0,
      `${chrome.navCount} nav elements visible`,
    );
    check(
      `${viewport.name} driver mode: confirm action visible without scrolling`,
      chrome.confirmVisible,
      `confirm bottom ${Math.round(chrome.confirmBottom)} vs viewport ${chrome.viewport}`,
    );
    check(`${viewport.name} driver mode: no raw Maps URLs in stop display`, !chrome.rawUrl);
    check(
      `${viewport.name} driver mode: no horizontal overflow`,
      chrome.docOverflow <= 0,
      `doc +${chrome.docOverflow}px`,
    );

    // long stress order: even with long instructions/many portions the actions stay put
    await page.evaluate(() => {
      const scroller = [...document.querySelectorAll('div')].find(
        (el) => el.scrollHeight > el.clientHeight + 50 && getComputedStyle(el).overflowY === 'auto',
      );
      scroller?.scrollTo(0, scroller.scrollHeight);
    });
    await page.waitForTimeout(400);
    const afterScroll = await page.evaluate(() => {
      const confirm = [...document.querySelectorAll('button')].find((el) =>
        el.textContent?.includes('Xác nhận đã giao'),
      );
      const rect = confirm?.getBoundingClientRect();
      const nav2 = [...document.querySelectorAll('a')].find((el) =>
        el.textContent?.includes('Chỉ đường'),
      );
      const navRect = nav2?.getBoundingClientRect();
      return {
        confirmVisible: Boolean(rect && rect.bottom <= window.innerHeight + 1 && rect.height > 0),
        navigateVisible: Boolean(
          navRect && navRect.bottom <= window.innerHeight + 1 && navRect.height > 0,
        ),
      };
    });
    check(
      `${viewport.name} driver mode: confirm + navigate remain visible after content scroll`,
      afterScroll.confirmVisible && afterScroll.navigateVisible,
    );

    await page.screenshot({ path: `${SCREENSHOT_DIR}/mq-driver-${viewport.name}.png` });

    // payment sheet
    await page.evaluate(() => {
      const scroller = [...document.querySelectorAll('div')].find(
        (el) => getComputedStyle(el).overflowY === 'auto',
      );
      scroller?.scrollTo(0, 0);
    });
    const confirmButton = page.getByRole('button', { name: /Xác nhận đã giao/ }).first();
    await confirmButton.click();
    await page.waitForTimeout(700);
    const sheet = await page.evaluate(() => {
      const sheetButtons = [...document.querySelectorAll('button')].filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.height > 0 && rect.bottom <= window.innerHeight + 1;
      });
      const collectFull = sheetButtons.some((el) => el.textContent?.includes('Thu đủ'));
      const unpaid = sheetButtons.some((el) => el.textContent?.includes('chưa thu'));
      const partialInput = document.querySelector('input[inputmode="decimal"]');
      return { collectFull, unpaid, partialInput: Boolean(partialInput) };
    });
    check(
      `${viewport.name} payment sheet: collect-full, partial input and unpaid options all visible within viewport`,
      sheet.collectFull && sheet.unpaid && sheet.partialInput,
      JSON.stringify(sheet),
    );
    await page.screenshot({ path: `${SCREENSHOT_DIR}/mq-payment-sheet-${viewport.name}.png` });

    // keyboard-open simulation: with interactiveWidget resizes-content the
    // visible viewport shrinks; the sheet must keep its actions reachable.
    await page.setViewportSize({
      width: viewport.width,
      height: Math.round(viewport.height * 0.55),
    });
    await page.waitForTimeout(500);
    const keyboardCheck = await page.evaluate(() => {
      const visible = (el) => {
        const r = el?.getBoundingClientRect();
        return Boolean(r && r.height > 0 && r.bottom <= window.innerHeight + 1 && r.top >= 0);
      };
      const collect = [...document.querySelectorAll('button')].find((el) =>
        el.textContent?.includes('Thu đủ'),
      );
      const input = document.querySelector('input[inputmode="decimal"]');
      return { collect: visible(collect), input: visible(input) };
    });
    check(
      `${viewport.name} payment sheet: actions remain reachable with reduced viewport (keyboard open)`,
      keyboardCheck.collect,
      JSON.stringify(keyboardCheck),
    );
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.waitForTimeout(400);

    // complete the stop with full collection; next stop should appear at top
    const collect = page.getByRole('button', { name: /Thu đủ/ }).first();
    if (await collect.count()) {
      await collect.click();
      await page.waitForTimeout(2500);
      const next = await page.evaluate(() => {
        const confirm = [...document.querySelectorAll('button')].find((el) =>
          el.textContent?.includes('Xác nhận đã giao'),
        );
        const rect = confirm?.getBoundingClientRect();
        return {
          confirmVisible: Boolean(rect && rect.bottom <= window.innerHeight + 1),
          sheetGone: ![...document.querySelectorAll('button')].some((el) =>
            el.textContent?.includes('Thu đủ'),
          ),
        };
      });
      check(
        `${viewport.name} after completion: next stop shown, sheet closed, actions visible`,
        next.confirmVisible && next.sheetGone,
        JSON.stringify(next),
      );
      await page.screenshot({ path: `${SCREENSHOT_DIR}/mq-driver-next-${viewport.name}.png` });
    }

    // exit driver mode and return — trip must persist
    await page.getByRole('link', { name: /Thoát/ }).click();
    await page.waitForURL(/\/delivery/, { timeout: 15000 });
    await page.waitForTimeout(800);
    const navBack = await page.evaluate(() => {
      const navs = [...document.querySelectorAll('nav')].filter(
        (el) => el.getBoundingClientRect().height > 0 && el.closest('aside') == null,
      );
      return navs.some((el) => el.getBoundingClientRect().top > window.innerHeight / 2);
    });
    check(`${viewport.name} exiting driver mode restores bottom nav`, navBack);

    await page.goto(`${BASE}/delivery/trip`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    const stillActive = await page.evaluate(() =>
      [...document.querySelectorAll('button')].some((el) =>
        el.textContent?.includes('Xác nhận đã giao'),
      ),
    );
    check(`${viewport.name} returning to driver mode: trip still active`, stillActive);
    await context.close();
  }

  // ---------- 4. returning/completion mode ----------
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      storageState,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);

    // complete all remaining stops through the UI-independent service path
    // by repeatedly confirming in the UI — the orders are small.
    for (let i = 0; i < 12; i += 1) {
      await page.goto(`${BASE}/delivery/trip`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(900);
      const done = await page.evaluate(() =>
        document.body.textContent?.includes('Đã giao hết đơn'),
      );
      if (done) break;
      const confirm = page.getByRole('button', { name: /Xác nhận đã giao/ }).first();
      if (!(await confirm.count())) break;
      await confirm.click();
      await page.waitForTimeout(600);
      const collect = page.getByRole('button', { name: /Thu đủ/ }).first();
      const alreadyPaid = page.getByRole('button', { name: /Khách đã trả đủ/ }).first();
      const unpaid = page.getByRole('button', { name: /chưa thu/ }).first();
      if (await collect.count()) await collect.click();
      else if (await alreadyPaid.count()) await alreadyPaid.click();
      else if (await unpaid.count()) await unpaid.click();
      else break;
      await page.waitForTimeout(2200);
    }

    const completion = await page.evaluate(() => {
      const home = [...document.querySelectorAll('a')].find((el) =>
        el.textContent?.includes('Chỉ đường về'),
      );
      const end = [...document.querySelectorAll('button')].find((el) =>
        el.textContent?.includes('Kết thúc chuyến giao'),
      );
      const homeRect = home?.getBoundingClientRect();
      const endRect = end?.getBoundingClientRect();
      return {
        homeVisible: Boolean(homeRect && homeRect.bottom <= window.innerHeight + 1),
        endVisible: Boolean(endRect && endRect.bottom <= window.innerHeight + 1),
      };
    });
    check(
      'completion mode: navigate-home and end-trip accessible without scrolling',
      completion.homeVisible && completion.endVisible,
      JSON.stringify(completion),
    );
    await page.screenshot({ path: `${SCREENSHOT_DIR}/mq-completion.png` });
    await context.close();
  }

  console.log(failures === 0 ? 'mobile QA: all checks passed' : `mobile QA: ${failures} FAILURES`);
  if (failures > 0) process.exitCode = 1;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
  await replset.stop();
}
