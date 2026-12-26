// Scan interactive states: populated edit forms, detail pages, route preview.
import { chromium } from 'playwright';
import { signIn, harvestOrdersFromDb } from './qa-lib.mjs';
import { readFileSync } from 'node:fs';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
const BASE = 'http://localhost:3199';
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const OUT = 'artifacts/qa-scan';
mkdirSync(OUT, { recursive: true });

const scanScript = () => {
  const vw = window.innerWidth;
  const main = document.querySelector('main') ?? document.body;
  const offenders = [];
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_ELEMENT);
  let node = walker.currentNode;
  while (node) {
    const r = node.getBoundingClientRect();
    if (r.width >= 3 && r.height >= 2 && (r.right > vw + 1 || r.left < -1)) {
      const cs = getComputedStyle(node);
      if (cs.visibility !== 'hidden') {
        offenders.push({
          tag: node.tagName.toLowerCase(),
          cls: (node.className?.toString?.() ?? '').slice(0, 80),
          left: Math.round(r.left),
          right: Math.round(r.right),
          over: Math.round(Math.max(r.right - vw, -r.left)),
          text: (node.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50),
        });
      }
    }
    node = walker.nextNode();
  }
  return { vw, totalOffenders: offenders.length, offenders: offenders.slice(0, 12) };
};

const browser = existsSync(EDGE)
  ? await chromium.launch({ executablePath: EDGE, headless: true })
  : await chromium.launch({ headless: true });
const { boot, bp, storageState } = await signIn(browser);

// harvest IDs from the database — deterministic
const replset = readFileSync('.qa-replset-uri', 'utf8').trim();
const orderLinksDb = await harvestOrdersFromDb(replset);
const orderHref = orderLinksDb[0];
await bp.goto(`${BASE}/customers`, { waitUntil: 'networkidle' });
const customerHref = await bp
  .locator('a[href^="/customers/"]:not([href="/customers/new"])')
  .first()
  .getAttribute('href');
await bp.goto(`${BASE}/locations`, { waitUntil: 'networkidle' });
const locationHref = await bp
  .locator('a[href*="/locations/"]')
  .evaluateAll((els) =>
    els.map((e) => e.getAttribute('href')).find((h) => /\/locations\/[a-f0-9]{24}$/.test(h ?? '')),
  )
  .catch(() => null);
console.log('ids:', orderHref, customerHref, locationHref);
await boot.close();

const STATES = [
  { path: orderHref, name: 'order-detail' },
  { path: `${orderHref}/edit`, name: 'order-edit' },
  { path: customerHref, name: 'customer-detail' },
  { path: `${customerHref}/edit`, name: 'customer-edit' },
  locationHref ? { path: locationHref, name: 'location-detail' } : null,
  { path: '/customers/new', name: 'customer-new' },
  { path: '/delivery/plan', name: 'route-preview-empty' },
  { path: '/locations/new', name: 'location-new' },
  { path: '/settings/data', name: 'data-trash' },
].filter(Boolean);

const results = {};
for (const vpName of ['320x568', '401x790']) {
  const [w, h] = vpName.split('x').map(Number);
  const context = await browser.newContext({
    viewport: { width: w, height: h },
    storageState,
    isMobile: true,
    hasTouch: true,
  });
  for (const st of STATES) {
    const page = await context.newPage();
    try {
      await page.goto(`${BASE}${st.path}`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(900);
      // expand collapsible content (portion customization, detail sections) so
      // the scan covers the populated interactive state, not just the collapsed one
      for (let i = 0; i < 10; i += 1) {
        const exp = page.locator('main button[aria-expanded="false"]').first();
        if ((await exp.count()) === 0) break;
        await exp.click().catch(() => {});
        await page.waitForTimeout(150);
      }
      results[`${st.name}@${vpName}`] = await page.evaluate(scanScript);
      await page.screenshot({ path: `${OUT}/${st.name}-${vpName}.png` });
      await page.evaluate(() => {
        const m = document.querySelector('main');
        if (m) m.scrollTop = m.scrollHeight;
        window.scrollTo(0, document.body.scrollHeight);
      });
      await page.waitForTimeout(500);
      const scrolled = await page.evaluate(scanScript);
      results[`${st.name}@${vpName}`].scrolledOffenders = scrolled.totalOffenders ?? 0;
      await page.screenshot({ path: `${OUT}/${st.name}-${vpName}-scrolled.png` });
    } catch (e) {
      results[`${st.name}@${vpName}`] = { error: String(e).slice(0, 100) };
    }
    await page.close();
  }
  await context.close();
}
writeFileSync(`${OUT}/scan-states.json`, JSON.stringify(results, null, 1));
for (const [key, r] of Object.entries(results)) {
  if (r.error) {
    console.log(`${key}: ERROR ${r.error}`);
    continue;
  }
  console.log(`${key}: offenders=${r.totalOffenders}`);
  const seen = new Set();
  for (const o of r.offenders ?? []) {
    const sig = o.tag + o.cls.slice(0, 40);
    if (seen.has(sig)) continue;
    seen.add(sig);
    console.log(
      `   +${o.over}px <${o.tag}> [${o.left}..${o.right}] ${o.cls.slice(0, 55)}"${o.text.slice(0, 30)}"`,
    );
  }
}
await browser.close();
