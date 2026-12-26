// Verify the Default Starting Address feature end-to-end in the QA env.
import { launchBrowser } from './qa-lib.mjs';
import fs from 'node:fs';

const BASE = 'http://localhost:3199';
const OUT = 'artifacts/qa-origin';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}${detail ? ` (${detail})` : ''}`);
};

const browser = await launchBrowser();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();

// sign in
await page.goto(BASE);
await page.fill('input[type="password"], input[type="text"]', 'qa-passcode');
await page.keyboard.press('Enter');
await page.waitForTimeout(1500);

// --- 1. settings: origin configured state + autocomplete input present
await page.goto(`${BASE}/settings`);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/settings.png`, fullPage: true });
const originSection = await page.getByText('Điểm xuất phát').first().isVisible();
check('settings shows Điểm xuất phát section', originSection);
const originInput = page.getByPlaceholder(/Ví dụ: 12345/);
check('autocomplete input present with placeholder', await originInput.isVisible());
const inputRole = await originInput.getAttribute('role');
check('input has combobox role for autocomplete', inputRole === 'combobox', `role=${inputRole}`);
const currentValue = await page.getByText('Điểm xuất phát hiện tại').first().isVisible();
check('current origin displayed', currentValue);

// --- 2. delivery queue: plan proceeds without entering origin
await page.goto(`${BASE}/delivery`);
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/delivery.png`, fullPage: true });

// select all available orders
const boxes = page.locator('input[type="checkbox"]');
const count = await boxes.count();
for (let i = 0; i < count; i += 1) {
  const box = boxes.nth(i);
  if (!(await box.isChecked())) await box.click();
}
await page.waitForTimeout(400);
const planButton = page.getByRole('button', { name: /Lên lộ trình/ }).first();
check('plan button enabled (origin configured)', await planButton.isEnabled());
await planButton.click();
await page.waitForURL(/\/delivery\/plan/, { timeout: 30000 });
await page.waitForTimeout(3000);

// --- 3. plan preview: read-only origin display, no alt-origin controls
await page.screenshot({ path: `${OUT}/plan-preview.png`, fullPage: true });
check(
  'read-only origin row visible',
  await page.getByText('Xuất phát từ').first().isVisible(),
);
check(
  'settings shortcut link present',
  await page.getByText('Cài đặt điểm xuất phát').first().isVisible(),
);
check(
  'no alt-origin override UI',
  !(await page.getByText('Xuất phát từ nơi khác').first().isVisible().catch(() => false)),
);
check(
  'no per-trip origin input field',
  (await page.getByPlaceholder(/link Google Maps xuất phát/).count()) === 0,
);
check(
  'end-of-trip stat uses one-way label',
  await page.getByText('Xong đơn cuối khoảng').first().isVisible(),
);
check(
  'old round-trip label gone',
  !(await page.getByText('Về đến nơi khoảng').first().isVisible().catch(() => false)),
);
const starCount = await page.getByText('★').count();
check('origin star marker rendered', starCount >= 1, `${starCount} stars`);

// measure overflow + origin row geometry
const overflow = await page.evaluate(() => {
  const offenders = [];
  for (const el of document.querySelectorAll('body *')) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (rect.right > window.innerWidth + 1 || rect.left < -1) {
      offenders.push(`${el.tagName}.${el.className?.toString().slice(0, 60)}`);
    }
  }
  return { width: document.documentElement.clientWidth, offenders: offenders.slice(0, 5) };
});
check('no horizontal overflow at 390px', overflow.offenders.length === 0, overflow.offenders.join('; '));

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
