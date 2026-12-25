import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const baseUrl = process.env.APP_URL ?? 'http://localhost:3000';
const defaultEdgePath = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const executablePath = process.env.EDGE_PATH ?? defaultEdgePath;

if (!existsSync(executablePath)) {
  console.error(`Browser executable not found: ${executablePath}. Set EDGE_PATH.`);
  process.exit(2);
}

const routes = [
  ['/orders', 'Orders built around exact portions'],
  ['/kitchen', 'Food instructions stay impossible to miss'],
  ['/delivery', 'One active trip, explicit stops, no silent additions'],
  ['/reports', 'Booked sales and receipts are never blended'],
];

const browser = await chromium.launch({ executablePath, headless: true });
const failures = [];

for (const mode of [
  { name: 'desktop', viewport: { width: 1440, height: 1000 }, isMobile: false },
  { name: 'mobile', viewport: { width: 390, height: 844 }, isMobile: true },
]) {
  const context = await browser.newContext({
    viewport: mode.viewport,
    isMobile: mode.isMobile,
    hasTouch: mode.isMobile,
  });
  const page = await context.newPage();

  for (const [route, expectedText] of routes) {
    const response = await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });
    const body = await page.locator('body').textContent();
    const layout = await page.evaluate(() => ({
      width: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      sidebarVisible:
        getComputedStyle(document.querySelector('aside') ?? document.body).display !== 'none',
      bottomNavVisible:
        getComputedStyle(
          document.querySelector('nav[aria-label="Operations navigation"]') ?? document.body,
        ).display !== 'none',
    }));

    if (!response?.ok()) failures.push(`${mode.name} ${route}: HTTP ${response?.status()}`);
    if (!body?.includes(expectedText))
      failures.push(`${mode.name} ${route}: missing expected heading`);
    if (!body?.includes('M0'))
      failures.push(`${mode.name} ${route}: missing explicit M0 fixture labeling`);
    if (layout.scrollWidth > layout.width)
      failures.push(`${mode.name} ${route}: horizontal overflow`);
    if (mode.name === 'desktop' && !layout.sidebarVisible)
      failures.push(`${mode.name} ${route}: sidebar hidden`);
    if (mode.name === 'mobile' && !layout.bottomNavVisible)
      failures.push(`${mode.name} ${route}: bottom nav hidden`);
  }
  await context.close();
}

const health = await (await fetch(`${baseUrl}/api/health`)).json();
if (!health.ok || health.integrations.database !== false || health.timeZone !== 'America/Chicago') {
  failures.push('/api/health: unexpected redacted status payload');
}

await browser.close();

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}

console.log(`UI smoke passed for ${routes.length} routes at desktop and mobile widths.`);
