import { launchBrowser, signIn } from './qa-lib.mjs';

const base = 'http://localhost:3199';
const browser = await launchBrowser();
const failures = [];
function check(name, cond) {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`);
  if (!cond) failures.push(name);
}

// ===== KITCHEN at 320px (harshest mobile) =====
const ctx = await browser.newContext({
  viewport: { width: 320, height: 568 },
  storageState: (await signIn(browser)).storageState,
});
const page = await ctx.newPage();
await page.goto(`${base}/kitchen?date=2026-12-26`);
await page.waitForLoadState('networkidle');
await page.waitForTimeout(1200);

// exactly 3 tabs with correct labels
const tabTexts = await page
  .locator('button')
  .evaluateAll((els) =>
    els
      .map((e) => e.textContent?.trim() ?? '')
      .filter((t) => /^(Chưa làm|Đã làm|Đã đóng gói)/.test(t)),
  );
check(
  'exactly three tabs with correct labels',
  tabTexts.length === 3 &&
    tabTexts.some((t) => t.startsWith('Chưa làm')) &&
    tabTexts.some((t) => t.startsWith('Đã làm')) &&
    tabTexts.some((t) => t.startsWith('Đã đóng gói')),
);
console.log('  tabs:', tabTexts);

// tabs fit in a single row within viewport — bounding rect measurement
const tabsBox = await page.evaluate(() => {
  const buttons = [...document.querySelectorAll('button')].filter((b) =>
    /^(Chưa làm|Đã làm|Đã đóng gói)/.test(b.textContent?.trim() ?? ''),
  );
  if (!buttons.length) return null;
  const tops = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top)));
  const rights = buttons.map((b) => b.getBoundingClientRect().right);
  return { rows: tops.size, maxRight: Math.max(...rights), vw: window.innerWidth };
});
check('tabs in a single row', tabsBox?.rows === 1);
check('tabs fit within viewport width', tabsBox && tabsBox.maxRight <= tabsBox.vw);

// default tab is Chưa làm
const activeTab = await page.evaluate(() => {
  const buttons = [...document.querySelectorAll('button')].filter((b) =>
    /^(Chưa làm|Đã làm|Đã đóng gói)/.test(b.textContent?.trim() ?? ''),
  );
  const active = buttons.find((b) => b.className.includes('bg-secondary'));
  return active?.textContent?.trim() ?? '';
});
check('default tab is Chưa làm', activeTab.startsWith('Chưa làm'));

// no horizontal overflow
const overflow = await page.evaluate(
  () => document.documentElement.scrollWidth - window.innerWidth,
);
check('no horizontal overflow at 320px', overflow <= 0);

// component-level rects — the shell can mask document-level overflow
const offenders = await page.evaluate(() => {
  const vw = window.innerWidth;
  let count = 0;
  const details = [];
  for (const el of document.querySelectorAll('main *')) {
    const r = el.getBoundingClientRect();
    if (r.width && r.right > vw + 0.5 && r.left < vw) {
      count += 1;
      if (details.length < 4) details.push(`${el.tagName}@${Math.round(r.left)}->${Math.round(r.right)}`);
    }
  }
  return { count, details };
});
console.log('  offenders:', offenders.details.join(' ') || 'none');
check('no component-level overflow at 320px', offenders.count === 0);

// tab labels fully readable — no truncation
const truncated = await page.evaluate(() => {
  const buttons = [...document.querySelectorAll('button')].filter((b) =>
    /^(Chưa làm|Đã làm|Đã đóng gói)/.test(b.textContent?.trim() ?? ''),
  );
  return buttons.map((b) => {
    const span = b.querySelector('span');
    return span ? { text: span.textContent, cut: span.scrollWidth > span.clientWidth + 1 } : null;
  });
});
console.log('  label truncation:', JSON.stringify(truncated));
check('tab labels fully readable (no truncation)', truncated.every((t) => t && !t.cut));

// summary strip: total + 3 state counts
const stripText = await page.locator('main').first().textContent();
check(
  'summary shows portions total and three states',
  /Phần/.test(stripText) &&
    /Chưa làm/.test(stripText) &&
    /Đã làm/.test(stripText) &&
    /Đã đóng gói/.test(stripText),
);

// advance flow: click first "Làm xong", verify item leaves pending count
const before = await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) =>
    x.textContent?.trim().startsWith('Chưa làm'),
  );
  return b?.textContent?.match(/(\d+)/)?.[1] ?? '?';
});
const prepareBtn = page.getByRole('button', { name: 'Làm xong', exact: true }).first();
check('advance action exists in default tab', (await prepareBtn.count()) > 0);
if ((await prepareBtn.count()) > 0) {
  await prepareBtn.click();
  await page.waitForTimeout(1500);
  const after = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) =>
      x.textContent?.trim().startsWith('Chưa làm'),
    );
    return b?.textContent?.match(/(\d+)/)?.[1] ?? '?';
  });
  check('pending count decreased after advance', Number(after) === Number(before) - 1);
  // undo exists for prepared items — switch to Đã làm tab
  await page
    .getByRole('button', { name: /^Đã làm/ })
    .first()
    .click();
  await page.waitForTimeout(800);
  const undoCount = await page.locator('button[aria-label*="Lùi phần"]').count();
  check('undo action available for prepared items', undoCount > 0);
  if (undoCount > 0) {
    await page.locator('button[aria-label*="Lùi phần"]').first().click();
    await page.waitForTimeout(1500);
    const restored = await page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((x) =>
        x.textContent?.trim().startsWith('Chưa làm'),
      );
      return b?.textContent?.match(/(\d+)/)?.[1] ?? '?';
    });
    check('undo restores pending count', restored === before);
  }
}
// allergy warning preserved
const allergyVisible = await page
  .locator('text=/dị ứng/i')
  .first()
  .isVisible()
  .catch(() => false);
check('allergy warnings visible in kitchen', allergyVisible);

await page.screenshot({ path: 'artifacts/qa-scan/kitchen-320.png' });
await page.evaluate(() => window.scrollTo(0, 99999));
await page.waitForTimeout(400);
await page.screenshot({ path: 'artifacts/qa-scan/kitchen-320-scrolled.png' });
console.log('kitchen checks done');

// ===== CUSTOMERS =====
await page.goto(`${base}/customers`);
await page.waitForLoadState('networkidle');
// trash button per row
const trashButtons = page.locator('button[aria-label*="Xóa khách hàng"]');
const trashCount = await trashButtons.count();
check('trash button on every customer row', trashCount > 0);
// touch target size
if (trashCount > 0) {
  const box = await trashButtons.first().boundingBox();
  check('trash button touch target >= 40px', box && box.width >= 40 && box.height >= 40);
  const rowsBefore = await page
    .locator('a[href^="/customers/"]')
    .evaluateAll(
      (els) =>
        els.filter((e) => /\/customers\/[a-f0-9]{24}/.test(e.getAttribute('href') ?? '')).length,
    );
  await trashButtons.first().click();
  await page.waitForTimeout(500);
  // confirmation dialog with exact text
  const dialogText = await page
    .locator('[role="dialog"]')
    .textContent()
    .catch(() => '');
  check(
    'confirmation dialog shows exact text',
    dialogText.includes('Bạn có chắc chắn muốn xóa khách hàng này khỏi danh sách khách quen?'),
  );
  await page.screenshot({ path: 'artifacts/qa-scan/customer-delete-dialog.png' });
  // confirm → row removed immediately without refresh
  await page.locator('[role="dialog"]').getByRole('button', { name: 'Xóa khách hàng' }).click();
  await page.waitForTimeout(1500);
  const rowsAfter = await page
    .locator('a[href^="/customers/"]')
    .evaluateAll(
      (els) =>
        els.filter((e) => /\/customers\/[a-f0-9]{24}/.test(e.getAttribute('href') ?? '')).length,
    );
  check('customer removed immediately without refresh', rowsAfter === rowsBefore - 1);
}
await page.screenshot({ path: 'artifacts/qa-scan/customers-320.png' });

await browser.close();
console.log(failures.length ? `FAILURES: ${failures.join(' | ')}` : 'ALL PASS');
process.exit(failures.length ? 1 : 0);
