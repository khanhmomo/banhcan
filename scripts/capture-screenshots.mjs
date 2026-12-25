import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';

const baseUrl = process.env.APP_URL ?? 'http://localhost:3000';
const edgePath = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';

await mkdir('artifacts/screenshots', { recursive: true });
const browser = await chromium.launch({ executablePath: edgePath, headless: true });

const captures = [
  {
    name: 'desktop-orders',
    path: '/orders',
    viewport: { width: 1440, height: 1100 },
    isMobile: false,
  },
  {
    name: 'desktop-delivery',
    path: '/delivery',
    viewport: { width: 1440, height: 1100 },
    isMobile: false,
  },
  {
    name: 'mobile-kitchen',
    path: '/kitchen',
    viewport: { width: 390, height: 844 },
    isMobile: true,
  },
  {
    name: 'mobile-delivery',
    path: '/delivery',
    viewport: { width: 390, height: 844 },
    isMobile: true,
  },
];

for (const capture of captures) {
  const context = await browser.newContext({
    viewport: capture.viewport,
    isMobile: capture.isMobile,
    hasTouch: capture.isMobile,
    deviceScaleFactor: capture.isMobile ? 2 : 1,
  });
  const page = await context.newPage();
  await page.goto(`${baseUrl}${capture.path}`, { waitUntil: 'networkidle' });
  await page.screenshot({ path: `artifacts/screenshots/${capture.name}.png`, fullPage: false });
  const metrics = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
    title: document.title,
  }));
  console.log(capture.name, JSON.stringify(metrics));
  await context.close();
}

await browser.close();
