// Repeated reproduction test on shared harness.
import { launchBrowser, signIn, harvestOrdersFromDb, BASE } from './qa-lib.mjs';
const browser = await launchBrowser();
const { boot, storageState } = await signIn(browser);
const orderLinks = await harvestOrdersFromDb(
  process.env.QA_REPLSET ??
    (await import('node:fs')).readFileSync('.qa-replset-uri', 'utf8').trim(),
);
await boot.close();
console.log('testing', orderLinks.length, 'orders');
if (!orderLinks.length) {
  console.log('HARVEST FAILED');
  process.exit(1);
}

let fails = 0;
const ctx = await browser.newContext({
  viewport: { width: 320, height: 568 },
  storageState,
  isMobile: true,
  hasTouch: true,
});
const page = await ctx.newPage();
for (const vp of [
  [320, 568],
  [401, 790],
]) {
  await page.setViewportSize({ width: vp[0], height: vp[1] });
  for (const href of orderLinks) {
    for (let rep = 0; rep < 2; rep += 1) {
      await page.goto(`${BASE}${href}/edit`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(900);
      for (let i = 0; i < 10; i += 1) {
        const exp = page.locator('main button[aria-expanded="false"]').first();
        if ((await exp.count()) === 0) break;
        await exp.click().catch(() => {});
        await page.waitForTimeout(150);
      }
      const res = await page.evaluate(() => {
        const vw = window.innerWidth;
        const main = document.querySelector('main');
        let wide = 0;
        const leaves = [];
        main.querySelectorAll('*').forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width > vw + 1) {
            wide += 1;
            let wideChild = false;
            for (const c of el.children) {
              if (c.getBoundingClientRect().width > vw + 1) {
                wideChild = true;
                break;
              }
            }
            if (!wideChild)
              leaves.push(
                `${el.tagName.toLowerCase()}[w=${Math.round(r.width)}].${(el.className?.toString() ?? '').split(' ').slice(0, 4).join('.')} "${(el.textContent ?? '').trim().slice(0, 45)}"`,
              );
          }
        });
        return {
          wide,
          mainScroll: main.scrollWidth,
          mainLeft: main.scrollLeft,
          leaves: leaves.slice(0, 5),
        };
      });
      if (res.wide > 0 || res.mainScroll > vp[0] + 1) {
        fails += 1;
        console.log(
          `FAIL ${href.slice(-6)} @${vp[0]} rep${rep}: wide=${res.wide} mainScroll=${res.mainScroll} left=${res.mainLeft}`,
        );
        for (const l of res.leaves) console.log('   leaf:', l);
      }
    }
  }
}
console.log(fails === 0 ? 'ALL CLEAN' : `${fails} failing states`);
await browser.close();
process.exit(fails ? 1 : 0);
