// Post-deploy production scan: legacy errors must be gone.
import { launchBrowser } from './qa-lib.mjs';
import { readFileSync } from 'node:fs';

const envFile = Object.fromEntries(
  readFileSync('.env.local', 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.split('=')[0].trim(), l.split('=').slice(1).join('=').trim()]),
);
const browser = await launchBrowser();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 160));
});
page.on('pageerror', (err) => consoleErrors.push(String(err).slice(0, 160)));

await page.goto('https://banhcan.ktprod.com');
await page.fill('input[type="password"], input[type="text"]', envFile.ACCESS_PASSCODE);
await page.keyboard.press('Enter');
await page.waitForTimeout(2500);
await page.goto('https://banhcan.ktprod.com/settings');
await page.waitForTimeout(2500);
const input = page.getByPlaceholder(/Ví dụ: 12345/);
console.log('settings input present:', await input.isVisible());
await input.click();
await input.pressSequentially('5214 Momo', { delay: 80 });
await page.waitForTimeout(3000);
const suggestions = await page.locator('[role="listbox"] li').count();
console.log('suggestions:', suggestions);

await page.goto('https://banhcan.ktprod.com/orders/new');
await page.waitForTimeout(2000);
const legacy = consoleErrors.filter((l) => /LegacyApiNotActivated|GetPredictionsJson/i.test(l));
console.log('legacy errors:', legacy.length);
console.log('total console errors:', consoleErrors.length, consoleErrors.slice(0, 3));
await browser.close();
