import { launchBrowser, signIn, BASE } from './qa-lib.mjs';
const browser = await launchBrowser();
const { boot, storageState } = await signIn(browser);
await boot.close();
for (const [w, h] of [
  [320, 568],
  [401, 790],
]) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    storageState,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/delivery?date=2026-12-25`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const checkboxes = page.locator('main input[type="checkbox"]');
  const n = Math.min(5, await checkboxes.count());
  for (let i = 0; i < n; i += 1) {
    await checkboxes.nth(i).click();
    await page.waitForTimeout(200);
  }
  await page
    .getByRole('button', { name: /Lên lộ trình/ })
    .first()
    .click();
  await page.waitForURL(/\/delivery\/plan/, { timeout: 30000 });
  await page.waitForTimeout(2500);
  const offenders = await page.evaluate(() => {
    const vw = window.innerWidth;
    const out = [];
    document.querySelectorAll('main *').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width >= 3 && r.height >= 2 && (r.right > vw + 1 || r.left < -1)) {
        if (el.closest('[data-qa-scroller]')) return;
        out.push(
          `${el.tagName.toLowerCase()}.${(el.className?.toString() ?? '').slice(0, 40)} "${(el.textContent ?? '').trim().slice(0, 30)}"`,
        );
      }
    });
    return [...new Set(out)].slice(0, 5);
  });
  console.log(`plan-preview @${w}x${h}: offenders=${offenders.length}`, JSON.stringify(offenders));
  await page.screenshot({ path: `artifacts/qa-scan/plan-preview-${w}x${h}.png` });
  // scrolled
  await page.evaluate(() => {
    const m = document.querySelector('main');
    if (m) m.scrollTop = m.scrollHeight;
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `artifacts/qa-scan/plan-preview-${w}x${h}-scrolled.png` });
  const offenders2 = await page.evaluate(() => {
    const vw = window.innerWidth;
    let count = 0;
    document.querySelectorAll('main *').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (
        r.width >= 3 &&
        r.height >= 2 &&
        (r.right > vw + 1 || r.left < -1) &&
        !el.closest('[data-qa-scroller]')
      )
        count += 1;
    });
    return count;
  });
  console.log(`plan-preview @${w}x${h} scrolled: offenders=${offenders2}`);
  await ctx.close();
}
await browser.close();
