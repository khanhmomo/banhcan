// Component-level viewport conformance scanner.
// Methodology per release requirements: measure actual bounding rectangles of
// rendered components against the viewport. Ancestor overflow clipping is NOT
// a reason to exclude an element — clipping is exactly what hides defects
// from users. Only explicitly whitelisted local scrolling components exempt.
// Usage: BASE=http://localhost:3199 PASSCODE=qa-passcode node scripts/qa-scan.mjs [401x790]
import { chromium } from 'playwright';
import { signIn } from './qa-lib.mjs';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.BASE ?? 'http://localhost:3199';
const PASSCODE = process.env.PASSCODE ?? 'qa-passcode';
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const OUT = 'artifacts/qa-scan';
mkdirSync(OUT, { recursive: true });

const VIEWPORTS = process.argv[2]
  ? [process.argv[2]]
  : ['320x568', '375x667', '390x844', '401x790', '430x932'];

const PAGES = [
  { path: '/orders?date=2026-12-25', name: 'orders' },
  { path: '/orders/new', name: 'order-new' },
  { path: '/customers', name: 'customers' },
  { path: '/kitchen?date=2026-12-25', name: 'kitchen' },
  { path: '/delivery?date=2026-12-25', name: 'delivery' },
  { path: '/reports?date=2026-12-25', name: 'reports' },
  { path: '/locations', name: 'locations' },
  { path: '/settings', name: 'settings' },
  { path: '/settings/data', name: 'settings-data' },
  { path: '/delivery/history', name: 'trip-history' },
  { path: '/delivery/trip', name: 'driver-mode' },
];

const scanScript = () => {
  const vw = window.innerWidth;
  const main = document.querySelector('main');
  const out = {
    vw,
    docScrollW: document.documentElement.scrollWidth,
    mainScrollW: main ? main.scrollWidth : 0,
    mainClientW: main ? main.clientWidth : 0,
    offenders: [],
  };
  if (!main) return out;
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_ELEMENT);
  let node = walker.currentNode;
  while (node) {
    const el = node;
    const r = el.getBoundingClientRect();
    if (r.width >= 3 && r.height >= 2 && (r.right > vw + 1 || r.left < -1)) {
      // skip if contained within an ancestor that already fully contains it visually
      // (element is wider than viewport but fully inside viewport — impossible).
      // skip invisible zero-clip elements
      const cs = getComputedStyle(el);
      if (cs.visibility !== 'hidden' && cs.display !== 'none') {
        out.offenders.push({
          tag: el.tagName.toLowerCase(),
          cls: (el.className?.toString?.() ?? '').slice(0, 100),
          left: Math.round(r.left),
          right: Math.round(r.right),
          w: Math.round(r.width),
          over: Math.round(Math.max(r.right - vw, -r.left)),
          text: (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 55),
          role: el.getAttribute('role') ?? '',
          ariaLabel: (el.getAttribute('aria-label') ?? '').slice(0, 40),
        });
      }
    }
    node = walker.nextNode();
  }
  // dedupe: keep only the outermost offenders per chain to reduce noise —
  // but record count of total offenders
  out.totalOffenders = out.offenders.length;
  return out;
};

const browser = existsSync(EDGE)
  ? await chromium.launch({ executablePath: EDGE, headless: true })
  : await chromium.launch({ headless: true });

const { boot, storageState } = await signIn(browser, PASSCODE);
await boot.close();

const allResults = {};
for (const vpName of VIEWPORTS) {
  const [w, h] = vpName.split('x').map(Number);
  const context = await browser.newContext({
    viewport: { width: w, height: h },
    storageState,
    isMobile: true,
    hasTouch: true,
  });
  for (const pg of PAGES) {
    const page = await context.newPage();
    try {
      await page.goto(`${BASE}${pg.path}`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(900);
      const result = await page.evaluate(scanScript);
      await page.screenshot({ path: `${OUT}/${pg.name}-${vpName}.png` });
      // scroll the main region to the bottom and re-scan: sticky/fixed elements
      // and end-of-list content must remain inside the viewport too
      await page.evaluate(() => {
        const m = document.querySelector('main');
        if (m) m.scrollTop = m.scrollHeight;
        window.scrollTo(0, document.body.scrollHeight);
      });
      await page.waitForTimeout(600);
      const scrolled = await page.evaluate(scanScript);
      await page.screenshot({ path: `${OUT}/${pg.name}-${vpName}-scrolled.png` });
      result.scrolledOffenders = scrolled.totalOffenders ?? 0;
      result.scrolledSample = (scrolled.offenders ?? []).slice(0, 3);
      allResults[`${pg.name}@${vpName}`] = result;
    } catch (e) {
      allResults[`${pg.name}@${vpName}`] = { error: String(e).slice(0, 120) };
    }
    await page.close();
  }
  await context.close();
}
writeFileSync(`${OUT}/scan-results.json`, JSON.stringify(allResults, null, 1));

// summarize: pages with offenders
let worst = 0;
for (const [key, r] of Object.entries(allResults)) {
  if (r.error) {
    console.log(`${key}: ERROR ${r.error}`);
    continue;
  }
  const n = (r.totalOffenders ?? 0) + (r.scrolledOffenders ?? 0);
  worst = Math.max(worst, n);
  const mainScroll = r.mainScrollW - r.mainClientW;
  console.log(
    `${key}: offenders=${n} mainScrollX=+${mainScroll}px docScrollW=${r.docScrollW} vw=${r.vw}`,
  );
}
console.log(`\nresults written to ${OUT}/scan-results.json`);
await browser.close();
