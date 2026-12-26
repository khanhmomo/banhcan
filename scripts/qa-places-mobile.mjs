import { launchBrowser } from './qa-lib.mjs';
import { readFileSync } from 'node:fs';

const envFile = Object.fromEntries(
  readFileSync('.env.local', 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.split('=')[0].trim(), l.split('=').slice(1).join('=').trim()]),
);
const browser = await launchBrowser();
for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  const page = await (await browser.newContext({ viewport: vp })).newPage();
  await page.goto('http://localhost:3000');
  await page.fill('input[type="password"], input[type="text"]', envFile.ACCESS_PASSCODE);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2000);
  await page.goto('http://localhost:3000/settings');
  await page.waitForTimeout(1500);
  const input = page.getByPlaceholder(/Ví dụ: 12345/);
  const box = await input.boundingBox();
  console.log(`${vp.width}px: settings input visible=${await input.isVisible()} width=${Math.round(box?.width ?? 0)}`);
  // overflow scan on settings
  const offenders = await page.evaluate(() => {
    let count = 0;
    for (const el of document.querySelectorAll('main *')) {
      const rect = el.getBoundingClientRect();
      if (rect.width && rect.height && (rect.right > window.innerWidth + 1 || rect.left < -1)) count++;
    }
    return count;
  });
  console.log(`${vp.width}px: settings overflow offenders=${offenders}`);
  await page.close();
}
await browser.close();
