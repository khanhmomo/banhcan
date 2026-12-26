// The exact reported screen: delivery queue with 5 selected orders at 401x790.
import { launchBrowser, signIn, BASE } from './qa-lib.mjs';
const browser = await launchBrowser();
const { boot, storageState } = await signIn(browser);
await boot.close();
const ctx = await browser.newContext({
  viewport: { width: 401, height: 790 },
  storageState,
  isMobile: true,
  hasTouch: true,
});
const page = await ctx.newPage();
await page.goto(`${BASE}/delivery?date=2026-12-25`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
// select up to 5 orders
const checkboxes = page.locator('main input[type="checkbox"]');
const n = Math.min(5, await checkboxes.count());
console.log('checkboxes found:', await checkboxes.count());
for (let i = 0; i < n; i += 1) {
  await checkboxes.nth(i).click();
  await page.waitForTimeout(300);
}
await page.waitForTimeout(800);
const scan = () => {
  const vw = window.innerWidth;
  const offenders = [];
  document.querySelectorAll('main *, main + *, [class*="sticky"] *').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width >= 3 && r.height >= 2 && (r.right > vw + 1 || r.left < -1)) {
      offenders.push(
        `${el.tagName.toLowerCase()}[${Math.round(r.left)}..${Math.round(r.right)}].${(el.className?.toString() ?? '').slice(0, 40)} "${(el.textContent ?? '').trim().slice(0, 35)}"`,
      );
    }
  });
  return [...new Set(offenders)].slice(0, 8);
};
console.log('selected-state offenders:', JSON.stringify(await page.evaluate(scan), null, 1));
await page.screenshot({ path: 'artifacts/qa-scan/repro-5selected-401x790.png' });
// verify the planning button fully visible + tappable
const planBtn = page.getByRole('button', { name: /Lên lộ trình/ }).first();
if (await planBtn.count()) {
  const box = await planBtn.boundingBox();
  console.log(
    'plan button rect:',
    JSON.stringify(box),
    'viewport 401 — fully visible:',
    box && box.x >= 0 && box.x + box.width <= 401,
  );
  console.log(
    'plan button size:',
    box ? `${Math.round(box.width)}x${Math.round(box.height)}` : 'n/a',
  );
} else {
  console.log('plan button NOT FOUND — checking link variant');
  const planLink = page.getByRole('link', { name: /Lên lộ trình/ }).first();
  const box = await planLink.boundingBox().catch(() => null);
  console.log('plan link rect:', JSON.stringify(box));
}
// scrolled state: all 5 orders reachable, panel doesn't obstruct
await page.evaluate(() => {
  const m = document.querySelector('main');
  if (m) m.scrollTop = m.scrollHeight;
});
await page.waitForTimeout(500);
console.log('scrolled offenders:', JSON.stringify(await page.evaluate(scan)));
await page.screenshot({ path: 'artifacts/qa-scan/repro-5selected-401x790-scrolled.png' });
await browser.close();
