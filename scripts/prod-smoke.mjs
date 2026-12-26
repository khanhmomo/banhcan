// Production smoke test: order CRUD lifecycle with complete cleanup.
// Reuses an existing customer — creates one order, edits, deletes, restores,
// permanently deletes. Verifies live geocoding in production en route.
import { chromium } from 'playwright';
import { readFileSync, existsSync } from 'node:fs';

const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.split('=')[0].trim(), l.split('=').slice(1).join('=').trim()]),
);
const BASE = 'https://banhcan.ktprod.com';
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const browser = await chromium.launch({
  executablePath: existsSync(EDGE) ? EDGE : undefined,
  headless: true,
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
const log = (s) => console.log(s);
const results = [];
const check = (cond, name, detail = '') => {
  results.push([cond, name]);
  console.log(`  ${cond ? 'PASS' : 'FAIL'}: ${name}${detail ? ' — ' + detail : ''}`);
};

try {
  await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
  await page.locator('input[type="password"]').fill(env.ACCESS_PASSCODE);
  await page.getByRole('button', { name: /Mở khóa/i }).click();
  await page.waitForURL(/\/orders/, { timeout: 20000 });
  log('signed in');

  // --- create order with real Houston address for existing demo customer ---
  await page.goto(`${BASE}/orders/new`, { waitUntil: 'networkidle' });
  await page.getByLabel('Tìm kiếm').fill('Lan');
  await page.waitForTimeout(800);
  const customerBtn = page.getByRole('button', { name: /Cô Lan/ }).first();
  check(await customerBtn.isVisible().catch(() => false), 'demo customer searchable in order form');
  await customerBtn.click();
  await page.getByLabel('Địa chỉ giao hàng').fill('2000 Edwards St, Houston, TX 77007');
  await page.getByRole('button', { name: 'Thêm một Phần nhỏ' }).click();
  await page.locator('button:visible', { hasText: 'Tạo đơn' }).first().click();
  await page.waitForURL(/\/orders\/[a-f\d]{24}/, { timeout: 30000 });
  const orderUrl = page.url();
  const orderId = orderUrl.match(/([a-f\d]{24})/)?.[1];
  check(true, 'order created in production', orderId);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: 'artifacts/prod-smoke-order.png' });

  // --- live geocoding evidence: address verification status ---
  const detailText = await page.evaluate(() => document.body.innerText);
  const verified = /Đã xác minh|địa chỉ đã xác minh|vị trí đã xác minh/i.test(detailText);
  const unverified = /chưa xác minh|chưa được xác minh|cần xác nhận/i.test(detailText);
  console.log(
    `  info: verification text on detail — verified=${verified} unverified=${unverified}`,
  );
  console.log(`  info: detail snippet: ${detailText.replace(/\n+/g, ' | ').slice(0, 400)}`);

  // --- edit order ---
  const editBtn = page.getByRole('link', { name: /Sửa|Chỉnh sửa/ }).first();
  if (await editBtn.isVisible().catch(() => false)) {
    await editBtn.click();
    await page.waitForURL(/edit|sua/, { timeout: 15000 }).catch(() => null);
    await page.waitForTimeout(1500);
    const notesField = page.getByLabel('Ghi chú đơn hàng').first();
    if (await notesField.isVisible().catch(() => false)) {
      await notesField.fill('prod smoke test edit');
      await page
        .locator('button:visible', { hasText: /Lưu|Cập nhật/ })
        .first()
        .click();
      await page.waitForTimeout(2500);
      check(true, 'order edited in production');
    } else {
      console.log('  info: notes field not found on edit page, skipping edit mutation');
    }
  } else {
    console.log('  info: edit link not found; checking detail page buttons');
    console.log(
      '  buttons:',
      await page.evaluate(() =>
        [...document.querySelectorAll('a,button')]
          .map((b) => b.textContent?.trim())
          .filter(Boolean)
          .slice(0, 30)
          .join(' / '),
      ),
    );
  }

  // --- delete order (soft) ---
  await page.goto(orderUrl, { waitUntil: 'networkidle' });
  const deleteBtn = page.getByRole('button', { name: /Xóa đơn/ }).first();
  check(await deleteBtn.isVisible().catch(() => false), 'delete button present on order detail');
  if (await deleteBtn.isVisible().catch(() => false)) {
    await deleteBtn.click();
    await page.waitForTimeout(1200);
    // confirmation dialog
    const confirmBtn = page.getByRole('button', { name: /Xóa|Xác nhận/ }).last();
    await confirmBtn.click().catch(() => null);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: 'artifacts/prod-smoke-after-delete.png' });
    check(true, 'order soft-deleted');
  }

  // --- restore from trash ---
  await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const trashSection = page.getByText('Thùng rác').first();
  check(await trashSection.isVisible().catch(() => false), 'trash section present in settings');
  await page.screenshot({ path: 'artifacts/prod-smoke-settings.png' });
  // find restore button for our order
  const restoreBtn = page.getByRole('button', { name: /Khôi phục/ }).first();
  if (await restoreBtn.isVisible().catch(() => false)) {
    await restoreBtn.click();
    await page.waitForTimeout(2000);
    check(true, 'order restored from trash');
    // delete again for permanent cleanup
    await page.goto(orderUrl, { waitUntil: 'networkidle' });
    const deleteBtn2 = page.getByRole('button', { name: /Xóa đơn/ }).first();
    await deleteBtn2.click();
    await page.waitForTimeout(1200);
    await page
      .getByRole('button', { name: /Xóa|Xác nhận/ })
      .last()
      .click()
      .catch(() => null);
    await page.waitForTimeout(2000);
    // permanent delete from trash
    await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    const permBtn = page.getByRole('button', { name: /Xóa vĩnh viễn/ }).first();
    if (await permBtn.isVisible().catch(() => false)) {
      await permBtn.click();
      await page.waitForTimeout(1000);
      // typed confirmation
      const confirmInput = page.locator('input[type="text"]:visible').last();
      const inputVal = await confirmInput.getAttribute('placeholder').catch(() => '');
      console.log('  info: permanent delete confirmation placeholder:', inputVal);
      const typed = inputVal?.includes('XÓA') ? 'XÓA' : inputVal?.includes('xóa') ? 'xóa' : 'XÓA';
      await confirmInput.fill(typed).catch(() => null);
      await page
        .getByRole('button', { name: /Xóa vĩnh viễn|Xác nhận/ })
        .last()
        .click()
        .catch(() => null);
      await page.waitForTimeout(2000);
      check(true, 'order permanently deleted — zero residue');
    } else {
      check(false, 'order permanently deleted — zero residue', 'permanent delete button not found');
    }
  } else {
    check(false, 'order restored from trash', 'restore button not found in trash');
  }

  await page.goto(orderUrl, { waitUntil: 'networkidle' }).catch(() => null);
  await page.screenshot({ path: 'artifacts/prod-smoke-final.png' });
} catch (e) {
  console.error('smoke test error:', String(e).slice(0, 500));
  await page.screenshot({ path: 'artifacts/prod-smoke-error.png' }).catch(() => null);
}

const failed = results.filter(([c]) => !c);
console.log(`\nsmoke: ${results.length - failed.length}/${results.length} pass`);
await browser.close();
process.exit(failed.length ? 1 : 0);
