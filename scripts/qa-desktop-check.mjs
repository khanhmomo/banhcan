import { launchBrowser, signIn } from './qa-lib.mjs';
const browser = await launchBrowser();
const { storageState } = await signIn(browser);
const failures = [];
function check(name, cond) {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`);
  if (!cond) failures.push(name);
}
// desktop 1440px
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState })).newPage();
await page.goto('http://localhost:3199/kitchen?date=2026-12-26');
await page.waitForLoadState('networkidle');
await page.waitForTimeout(800);
const tabs = await page.evaluate(() => {
  const buttons = [...document.querySelectorAll('button')].filter((b) =>
    /^(Chưa làm|Đã làm|Đã đóng gói)/.test(b.textContent?.trim() ?? ''),
  );
  const tops = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top)));
  return { count: buttons.length, rows: tops.size };
});
check('desktop: three tabs single row', tabs.count === 3 && tabs.rows === 1);
await page.screenshot({ path: 'artifacts/qa-scan/kitchen-desktop.png' });

await page.goto('http://localhost:3199/customers');
await page.waitForLoadState('networkidle');
const trashCount = await page.locator('button[aria-label*="Xóa khách hàng"]').count();
check('desktop: trash buttons present', trashCount > 0);
await page.screenshot({ path: 'artifacts/qa-scan/customers-desktop.png' });
await browser.close();
console.log(failures.length ? `FAILURES: ${failures.join('|')}` : 'DESKTOP ALL PASS');
process.exit(failures.length ? 1 : 0);
