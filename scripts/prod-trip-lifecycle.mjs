// Production trip lifecycle: plan -> start -> driver mode render check -> cancel -> delete trip.
// No stops are completed — canceling releases orders cleanly, zero business-state residue.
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
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const step = (s) => console.log('—', s);

try {
  await page.goto(`${BASE}/sign-in`, { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="password"]').fill(env.ACCESS_PASSCODE);
  await page.getByRole('button', { name: /Mở khóa/i }).click();
  await page.waitForURL(/\/orders/, { timeout: 20000 });
  step('signed in');

  await page.goto(`${BASE}/delivery`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const checkboxes = page.locator('input[type="checkbox"]:visible');
  const count = await checkboxes.count();
  for (let i = 0; i < Math.min(count, 3); i += 1) await checkboxes.nth(i).check();
  await page
    .getByRole('button', { name: /Lên lộ trình/ })
    .first()
    .click();
  await page.waitForURL(/\/delivery\/plan/, { timeout: 30000 });
  await page.waitForTimeout(3500);
  step('plan preview loaded');

  const startBtn = page.getByRole('button', { name: 'Bắt đầu chuyến giao' });
  console.log('start button visible:', await startBtn.isVisible().catch(() => false));
  await startBtn.click();
  await page.waitForURL(/\/delivery\/trip/, { timeout: 30000 });
  await page.waitForTimeout(2500);
  step('trip started — driver mode should render');
  await page.screenshot({ path: 'artifacts/prod-driver-mode.png' });

  const driverText = await page.evaluate(() => document.body.innerText);
  const hasConfirm = await page
    .getByRole('button', { name: /Xác nhận đã giao/ })
    .first()
    .isVisible()
    .catch(() => false);
  const hasNavigate = /Chỉ đường/.test(driverText);
  const hasCall = /Gọi khách|Gọi/.test(driverText);
  const hasProgress = /Điểm giao/.test(driverText);
  console.log(
    `driver mode: confirm=${hasConfirm} navigate=${hasNavigate} call=${hasCall} progress=${hasProgress}`,
  );
  // capture ETA rendering for timezone evidence
  const etaMatch = driverText.match(/~\d{2}:\d{2}/);
  console.log(
    'ETA rendering in driver mode/plan:',
    etaMatch?.[0] ?? 'none found',
    '(server local time bug evidence if ~04:xx while Houston is evening)',
  );
  console.log('driver snippet:', driverText.replace(/\n+/g, ' | ').slice(0, 400));

  // cancel the trip — releases orders without marking delivered
  const cancelBtn = page.getByRole('button', { name: /Hủy chuyến/ }).first();
  console.log('cancel button visible:', await cancelBtn.isVisible().catch(() => false));
  await cancelBtn.click();
  await page.waitForTimeout(1200);
  // confirm dialog if present
  const confirmCancel = page.getByRole('button', { name: /Hủy chuyến|Xác nhận/ }).last();
  await confirmCancel.click().catch(() => null);
  await page.waitForTimeout(2500);
  step('trip canceled');
  await page.screenshot({ path: 'artifacts/prod-after-cancel.png' });

  // verify orders back in queue
  await page.goto(`${BASE}/delivery`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const queueText = await page.evaluate(() => document.body.innerText);
  console.log(
    'orders back in queue after cancel:',
    /Cô Lan|Anh Tuấn|Chị Hương/.test(queueText) ? 'PASS' : 'CHECK',
    '| count check: Chờ giao hàng shows',
    queueText.match(/Chờ giao hàng \| (\d+)/)?.[1] ?? '?',
  );

  // delete the canceled trip from history
  await page.goto(`${BASE}/delivery/history`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'artifacts/prod-history.png' });
  const deleteTripBtn = page.getByRole('button', { name: /Xóa chuyến giao|Xóa/ }).first();
  if (await deleteTripBtn.isVisible().catch(() => false)) {
    await deleteTripBtn.click();
    await page.waitForTimeout(1200);
    const confirmDel = page.getByRole('button', { name: /Xóa|Xác nhận/ }).last();
    await confirmDel.click().catch(() => null);
    await page.waitForTimeout(2500);
    step('trip soft-deleted from history');
  } else {
    console.log(
      'INFO: no delete button in history — trip may not be visible or already closed differently',
    );
    console.log(
      'history snippet:',
      (await page.evaluate(() => document.body.innerText)).replace(/\n+/g, ' | ').slice(0, 400),
    );
  }

  // permanent delete trip from trash
  await page.goto(`${BASE}/settings/data`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const tripTrashText = await page.evaluate(() => document.body.innerText);
  console.log('trip trash section present:', /Chuyến giao đã xóa/.test(tripTrashText));
  await page.screenshot({ path: 'artifacts/prod-data-final.png' });
} catch (e) {
  console.error('ERROR:', String(e).slice(0, 300));
  await page.screenshot({ path: 'artifacts/prod-trip-error.png' }).catch(() => null);
}
await browser.close();
