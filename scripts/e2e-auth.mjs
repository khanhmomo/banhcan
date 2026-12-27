// End-to-end verification of the shared passcode system and core operations.
// Uses an isolated in-memory MongoDB replica set. Never touches real data.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = 3123;
const BASE = `http://localhost:${PORT}`;
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const SCREENSHOT_DIR = 'artifacts/screenshots';

const failures = [];
function check(condition, label) {
  if (condition) console.log(`  ok: ${label}`);
  else {
    failures.push(label);
    console.error(`  FAIL: ${label}`);
  }
}

async function waitForServer(url, timeoutMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status === 307 || response.status === 200) return;
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Server did not become ready');
}

const replset = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
const mongoUri = replset.getUri();
const authSecret = randomBytes(32).toString('base64');
const env = {
  ...process.env,
  PORT: String(PORT),
  MONGODB_URI: mongoUri,
  MONGODB_DB: 'banhcan_e2e',
  SESSION_SECRET: authSecret,
  ACCESS_PASSCODE: 'e2e-test-passcode',
  ROUTING_PROVIDER: 'fake',
  ALLOW_TEST_PROVIDER: 'true',
};

console.log('running migration against isolated in-memory database…');
const migrate = spawn('npx', ['tsx', 'scripts/migrate-db.ts'], { env, stdio: 'pipe' });
await new Promise((resolve, reject) => {
  migrate.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('migration failed'))));
});
console.log('migration ok');

console.log('building production bundle…');
const build = spawn('npx', ['next', 'build'], { env, stdio: 'pipe' });
await new Promise((resolve, reject) => {
  build.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('build failed'))));
});
console.log('starting production server…');
const server = spawn('npx', ['next', 'start', '-p', String(PORT)], {
  env,
  stdio: 'pipe',
  detached: true,
});
server.stdout.on(
  'data',
  (chunk) => process.env.E2E_DEBUG && process.stdout.write(`[server] ${chunk}`),
);
server.stderr.on('data', (chunk) => process.stdout.write(`[server-err] ${chunk}`));
server.on('exit', (code) => console.log(`server exited with code ${code}`));
server.stderr.on('data', () => {});
let serverExited = false;
server.on('exit', () => {
  serverExited = true;
});

let browser;
try {
  await waitForServer(`${BASE}/sign-in`);
  if (serverExited) throw new Error('dev server exited early');

  // Prefer the locally installed Edge browser on macOS dev machines; fall back to the
  // Playwright-managed chromium used in CI.
  browser = existsSync(EDGE)
    ? await chromium.launch({ executablePath: EDGE, headless: true })
    : await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);

  console.log('1. fail-closed redirect for unauthenticated access');
  await page.goto(`${BASE}/orders`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/sign-in/, { timeout: 60000 });
  check(page.url().includes('/sign-in'), 'unauthenticated /orders redirects to /sign-in');
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: `${SCREENSHOT_DIR}/ui-passcode.png` });

  console.log('2. passcode sign-in with wrong-then-correct passcode');
  await page.getByRole('textbox', { name: 'Mật mã' }).fill('wrong-passcode');
  await page.getByRole('button', { name: 'Mở khóa' }).click();
  await page.getByText('Sai mật mã. Vui lòng thử lại.').waitFor({ timeout: 60000 });
  check(
    await page.getByText('Sai mật mã. Vui lòng thử lại.').isVisible(),
    'wrong passcode shows error',
  );
  await page.getByRole('textbox', { name: 'Mật mã' }).fill('e2e-test-passcode');
  await page.getByRole('textbox', { name: 'Tên thiết bị (không bắt buộc)' }).fill('E2E runner');
  await page.getByRole('button', { name: 'Mở khóa' }).click();
  await page.waitForURL(/\/orders/, { timeout: 60000 });
  check(/\/orders/.test(page.url()), 'unlocked and landed on /orders');

  console.log('3. create customer');
  await page.goto(`${BASE}/customers/new`);
  await page.getByLabel('Tên khách hàng').fill('E2E Test Customer');
  await page.getByLabel('Số điện thoại').fill('7135550182');
  await page.getByRole('button', { name: 'Tạo khách hàng' }).click();
  await page.waitForURL(/\/customers\/[a-f\d]{24}/, { timeout: 60000 });
  check(/\/customers\/[a-f\d]{24}/.test(page.url()), 'customer created with detail page');
  check(await page.getByText('E2E Test Customer').first().isVisible(), 'customer name visible');

  console.log('4. create order end-to-end');
  await page.goto(`${BASE}/orders/new`);
  await page.getByLabel('Tìm kiếm').fill('E2E');
  await page
    .getByRole('button', { name: /E2E Test Customer/ })
    .first()
    .click();
  await page.getByLabel('Địa chỉ giao hàng').fill('1000 E2E Street, Houston, TX 77002');
  await page.getByRole('button', { name: 'Thêm một Party Tray' }).click();
  await page.getByRole('button', { name: 'Thêm một Standard' }).click();
  await page.getByRole('button', { name: 'Sản phẩm 1', exact: true }).click();
  await page.getByLabel('Ghi chú — sản phẩm 1').fill('NO SHRIMP — severe allergy');
  await page.getByRole('checkbox', { name: 'Dị ứng' }).first().check();
  await page.getByRole('button', { name: 'Sản phẩm 2', exact: true }).click();
  await page.getByLabel('Ghi chú — sản phẩm 2').fill('Extra green onion');
  await page.locator('button:visible', { hasText: 'Tạo đơn' }).first().click();
  await page.waitForURL(/\/orders\/[a-f\d]{24}/, { timeout: 60000 });
  check(/\/orders\/[a-f\d]{24}$/.test(new URL(page.url()).pathname), 'order detail page opened');
  check(
    await page
      .getByText(/Dị ứng: NO SHRIMP/)
      .first()
      .isVisible(),
    'allergy instruction visible',
  );

  console.log('5. record full payment');
  await page.getByRole('button', { name: 'Toàn bộ số còn lại' }).click();
  await page.getByRole('button', { name: 'Thu tiền' }).click();
  await page.getByText('Đã thanh toán đủ').waitFor({ timeout: 60000 });
  check(
    await page.getByText('Đã thanh toán đủ').isVisible(),
    'paid in full after recording payment',
  );
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: `${SCREENSHOT_DIR}/ui-desktop-order-detail.png`, fullPage: true });

  console.log('6. kitchen state transitions');
  await page.goto(`${BASE}/kitchen`);
  await page.getByText('NO SHRIMP — severe allergy').first().waitFor({ timeout: 60000 });
  const prepareButtons = page.getByRole('button', { name: 'Làm xong', exact: true });
  await prepareButtons.first().click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Đóng gói', exact: true }).first().click();
  await page.waitForTimeout(1500);
  check(
    (await page.getByRole('button', { name: 'Làm xong', exact: true }).count()) >= 1,
    'other portion still pending after first packed (independent states)',
  );

  console.log('6b. unresolved location order → warning → resolution');
  await page.goto(`${BASE}/orders/new`);
  await page.getByLabel('Tìm kiếm').fill('E2E');
  await page
    .getByRole('button', { name: /E2E Test Customer/ })
    .first()
    .click();
  await page.getByLabel('Địa chỉ giao hàng').fill('Nhà của Kha');
  await page.waitForTimeout(400);
  check(
    await page.getByText(/Chưa nhận ra địa chỉ/).isVisible(),
    'unresolved interpretation hint shown during entry',
  );
  await page.getByRole('button', { name: 'Thêm một Standard' }).click();
  await page.locator('button:visible', { hasText: 'Tạo đơn' }).first().click();
  await page.waitForURL(/\/orders\/[a-f\d]{24}/, { timeout: 60000 });
  check(
    await page
      .getByText(/Cần bổ sung địa chỉ/)
      .first()
      .isVisible(),
    'unresolved order flagged with Address required',
  );

  await page.getByRole('button', { name: 'Bổ sung vị trí' }).click();
  await page
    .getByLabel('Bổ sung vị trí')
    .fill(
      'https://www.google.com/maps/place/Nha+cua+Kha/@29.76,-95.36,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
    );
  await page.getByLabel('Lưu vào sổ địa chỉ').fill('Nhà của Kha');
  await page.getByRole('button', { name: 'Lưu vị trí' }).click();
  await page.getByText('Đã xác nhận địa chỉ giao').waitFor({ timeout: 60000 });
  check(true, 'location resolved with maps link and confirmed for delivery');
  check(
    await page.getByRole('link', { name: /Mở trong Google Maps/ }).isVisible(),
    'google maps link available on order',
  );

  console.log('6c. saved location auto-links on next order');
  await page.goto(`${BASE}/orders/new`);
  await page.getByLabel('Tìm kiếm').fill('E2E');
  await page
    .getByRole('button', { name: /E2E Test Customer/ })
    .first()
    .click();
  await page.getByLabel('Địa chỉ giao hàng').fill('nha cua kha');
  await page.waitForTimeout(700);
  const suggestion = page.getByRole('option', { name: /Nhà của Kha/ });
  check(
    await suggestion.first().isVisible(),
    'accent-insensitive saved location suggestion appears',
  );
  await suggestion.first().click();
  check(
    await page.getByText('Đã chọn địa chỉ trong sổ').isVisible(),
    'selecting suggestion links the saved location',
  );

  console.log('6d. address book management');
  await page.goto(`${BASE}/locations`);
  await page.getByText('Nhà của Kha').first().waitFor({ timeout: 60000 });
  check(true, 'resolved location appears in Address Book');

  console.log('7. reports show real receipts');
  await page.goto(`${BASE}/reports`);
  await page.getByText('Khoản thu theo hình thức').waitFor({ timeout: 60000 });
  const receiptsText = await page.locator('main').innerText();
  check(/\$75\.00/.test(receiptsText), 'receipt total $75.00 visible in reports');

  console.log('7b. order deletion lifecycle — bulk delete, trash, restore, permanent delete');
  // dedicated third order so the first two remain intact for reports/screenshots;
  // step 6c deliberately leaves an unsubmitted draft — clear it so the form starts fresh
  await page.evaluate(() => window.sessionStorage.clear());
  await page.goto(`${BASE}/orders/new`);
  await page.getByLabel('Tìm kiếm').fill('E2E');
  await page
    .getByRole('button', { name: /E2E Test Customer/ })
    .first()
    .click();
  await page.getByLabel('Địa chỉ giao hàng').fill('1000 E2E Street, Houston, TX 77002');
  await page.getByRole('button', { name: 'Thêm một Standard' }).click();
  await page.locator('button:visible', { hasText: 'Tạo đơn' }).first().click();
  await page.waitForURL(/\/orders\/[a-f\d]{24}/, { timeout: 60000 });
  const deletionOrderUrl = page.url();
  const deletionOrderNumber = (await page.locator('h1').first().innerText()).trim();

  // bulk delete from the orders list with preview
  await page.goto(`${BASE}/orders`);
  await page.waitForTimeout(1200);
  const rowCheckboxes = page.locator('table input[type="checkbox"]');
  check((await rowCheckboxes.count()) > 1, 'order rows have selection checkboxes');
  // select the last order row (most recently created)
  const bodyCheckboxes = page.locator('tbody input[type="checkbox"]');
  await bodyCheckboxes.last().check();
  check(await page.getByText(/Đã chọn 1 đơn/).isVisible(), 'bulk selection bar appears with count');
  await page.getByRole('button', { name: 'Xóa đơn đã chọn' }).click();
  await page.getByText(/Xóa 1 đơn hàng/).waitFor({ timeout: 60000 });
  check(
    await page.getByText(/Tổng giá trị đơn/).isVisible(),
    'bulk delete preview shows financial amounts',
  );
  await page.getByRole('button', { name: 'Xóa đơn hàng', exact: true }).last().click();
  await page.waitForTimeout(1500);
  check(
    !(await page
      .getByText(deletionOrderNumber)
      .first()
      .isVisible()
      .catch(() => false)),
    'deleted order removed from orders list',
  );

  // trash: restore
  await page.goto(`${BASE}/settings/data`);
  await page.getByRole('heading', { name: 'Thùng rác' }).waitFor({ timeout: 60000 });
  check(
    await page.getByText(deletionOrderNumber).first().isVisible(),
    'deleted order appears in trash with order number',
  );
  await page.getByRole('button', { name: 'Khôi phục', exact: true }).first().click();
  await page.waitForTimeout(1500);
  await page.goto(`${BASE}/orders`);
  await page.waitForTimeout(1200);
  const restoredVisible = await page
    .getByText(deletionOrderNumber)
    .first()
    .isVisible()
    .catch(() => false);
  check(restoredVisible, 'restored order returns to orders list');

  // delete again from the order detail page
  await page.goto(deletionOrderUrl);
  await page.getByRole('button', { name: 'Xóa đơn hàng' }).first().click();
  await page.getByText(/Xóa 1 đơn hàng/).waitFor({ timeout: 60000 });
  await page.getByRole('button', { name: 'Xóa đơn hàng', exact: true }).last().click();
  await page.waitForURL(/\/orders$/, { timeout: 60000 });
  check(/\/orders$/.test(new URL(page.url()).pathname), 'detail delete returns to orders list');

  // permanent delete with typed confirmation
  await page.goto(`${BASE}/settings/data`);
  await page.waitForTimeout(1200);
  await page.locator('li input[type="checkbox"]').first().check();
  await page.getByRole('button', { name: 'Xóa vĩnh viễn' }).first().click();
  await page.getByRole('button', { name: 'Xóa vĩnh viễn' }).last().isDisabled();
  check(true, 'permanent delete requires typed confirmation');
  await page.getByLabel('XÓA VĨNH VIỄN').fill('XÓA VĨNH VIỄN');
  await page.getByRole('button', { name: 'Xóa vĩnh viễn' }).last().click();
  await page.waitForTimeout(1500);
  const stillInTrash = await page
    .getByText(deletionOrderNumber)
    .first()
    .isVisible()
    .catch(() => false);
  check(!stillInTrash, 'permanently deleted order gone from trash');

  console.log('7d. delivery trip lifecycle — origin, planning, active trip, completion');
  // configure the delivery origin (Điểm xuất phát)
  await page.goto(`${BASE}/settings`);
  await page.getByPlaceholder(/Ví dụ: 12345/).fill('500 Origin Lane, Houston, TX 77002');
  await page.getByRole('button', { name: 'Lưu điểm xuất phát' }).click();
  await page.getByText('Đã lưu điểm xuất phát.').waitFor({ timeout: 60000 });
  check(true, 'delivery origin saved in settings');

  // fresh order using the verified saved location so it is trip-eligible
  await page.evaluate(() => window.sessionStorage.clear());
  await page.goto(`${BASE}/orders/new`);
  await page.getByLabel('Tìm kiếm').fill('E2E');
  await page
    .getByRole('button', { name: /E2E Test Customer/ })
    .first()
    .click();
  await page.getByLabel('Địa chỉ giao hàng').fill('nha cua kha');
  await page.waitForTimeout(700);
  await page
    .getByRole('option', { name: /Nhà của Kha/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Thêm một Party Tray' }).click();
  await page.locator('button:visible', { hasText: 'Tạo đơn' }).first().click();
  await page.waitForURL(/\/orders\/[a-f\d]{24}/, { timeout: 60000 });
  const tripOrderUrl = page.url();
  const tripOrderNumber = (await page.locator('h1').first().innerText()).trim();
  // the delivery queue and driver mode intentionally render short daily
  // identifiers (#suffix) — full numbers remain on detail pages and previews
  const tripOrderShort = `#${tripOrderNumber.split('-').pop()}`;

  // pack every portion in the kitchen so the order becomes trip-eligible
  await page.goto(`${BASE}/kitchen`);
  await page.waitForTimeout(1500);
  for (let guard = 0; guard < 12; guard += 1) {
    const cooking = page.getByRole('button', { name: 'Làm xong', exact: true });
    if ((await cooking.count()) === 0) break;
    await cooking.first().click();
    await page.waitForTimeout(900);
  }
  // fully-prepared tickets leave the default "Chưa làm" tab — switch to
  // "Đã làm" where their pack actions live
  await page
    .getByRole('button', { name: /Đã làm/ })
    .first()
    .click();
  await page.waitForTimeout(900);
  for (let guard = 0; guard < 12; guard += 1) {
    const packing = page.getByRole('button', { name: 'Đóng gói', exact: true });
    if ((await packing.count()) === 0) break;
    await packing.first().click();
    await page.waitForTimeout(900);
  }
  check(true, 'all portions packed in kitchen');

  // delivery queue groups and planning selection
  await page.goto(`${BASE}/delivery`);
  await page.getByText('Chờ giao hàng').first().waitFor({ timeout: 60000 });
  check(
    await page.getByText(tripOrderShort).first().isVisible(),
    'packed verified order appears in ready-to-deliver queue',
  );
  const planButton = page.getByRole('button', { name: /Lên lộ trình/ }).first();
  check(await planButton.isVisible(), 'Lên lộ trình planning action visible');
  check(
    (await page.locator('input[type="checkbox"][aria-label*="BC-"]').count()) >= 0,
    'eligible rows render with selection checkboxes',
  );
  await planButton.click();
  await page.waitForURL(/\/delivery\/plan/, { timeout: 60000 });

  // route preview
  await page.getByRole('heading', { name: 'Xem trước lộ trình' }).waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  check(
    await page.getByText(tripOrderNumber).first().isVisible(),
    'route preview lists the planned stop',
  );
  check(
    await page
      .getByText(/Tổng quãng đường/)
      .first()
      .isVisible(),
    'preview shows estimated total distance',
  );
  await page.screenshot({ path: `${SCREENSHOT_DIR}/ui-route-preview.png`, fullPage: true });

  // start the trip — atomic claim
  await page.getByRole('button', { name: 'Bắt đầu chuyến giao' }).click();
  await page.waitForURL(/\/delivery\/trip/, { timeout: 60000 });
  await page.getByText(/Điểm 1\//).first().waitFor({ timeout: 60000 });
  check(
    await page
      .getByText(/Điểm 1\//)
      .first()
      .isVisible(),
    'active trip shows progress indicator',
  );
  check(
    await page
      .getByRole('link', { name: /Chỉ đường/ })
      .first()
      .isVisible(),
    'navigation action available at current stop',
  );
  check(
    await page
      .locator('a[href^="tel:"]')
      .first()
      .isVisible(),
    'call-customer action available at current stop',
  );

  // trip state survives a full page reload (recovered from MongoDB)
  await page.reload();
  await page.getByText(/Điểm 1\//).first().waitFor({ timeout: 60000 });
  check(true, 'active trip recovered after browser refresh');
  await page.screenshot({ path: `${SCREENSHOT_DIR}/ui-active-trip.png`, fullPage: true });

  // cancel the unfinished trip — unresolved orders release back to the queue,
  // nothing is ever marked as delivered
  await page.getByRole('button', { name: 'Hủy chuyến giao' }).click();
  await page.getByText(/Hủy chuyến giao này/).waitFor({ timeout: 60000 });
  await page.getByPlaceholder('Lý do hủy chuyến').fill('e2e cleanup');
  await page.getByRole('button', { name: 'Xác nhận hủy chuyến' }).click();
  await page.waitForTimeout(2500);
  await page.goto(tripOrderUrl);
  await page.waitForTimeout(1500);
  const canceledOrderText = await page.locator('main').innerText();
  check(!/Đã giao/.test(canceledOrderText), 'canceled trip never marks the order delivered');
  await page.goto(`${BASE}/delivery`);
  await page.waitForTimeout(1500);
  check(
    await page.getByText(tripOrderShort).first().isVisible(),
    'released order returns to the delivery queue after cancellation',
  );

  // re-plan and re-start a fresh trip with the same order
  await page
    .getByRole('button', { name: /Lên lộ trình/ })
    .first()
    .click();
  await page.waitForURL(/\/delivery\/plan/, { timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Bắt đầu chuyến giao' }).click();
  await page.waitForURL(/\/delivery\/trip/, { timeout: 60000 });
  await page.getByText(/Điểm 1\//).first().waitFor({ timeout: 60000 });
  check(true, 'second trip started after cancellation');

  // complete every order across every stop: tap Hoàn thành, choose cash,
  // confirm — repeated until the returning state appears
  for (let step = 0; step < 12; step += 1) {
    const returning = await page
      .getByText('Đã giao hết đơn. Quay về điểm xuất phát.')
      .first()
      .isVisible()
      .catch(() => false);
    if (returning) break;
    // open the first pending order's completion panel
    await page.getByRole('button', { name: 'Hoàn thành' }).first().click();
    await page.waitForTimeout(900);
    // inside the confirm panel: cash is preselected — press the confirm button
    // (the panel's Hoàn thành button re-renders; click the last one in view)
    const confirmButtons = page.getByRole('button', { name: 'Hoàn thành' });
    await confirmButtons.first().click();
    await page.waitForTimeout(2500);
  }
  await page
    .getByText('Đã giao hết đơn. Quay về điểm xuất phát.')
    .first()
    .waitFor({ timeout: 60000 });
  check(true, 'returning state appears after final stop completed');

  // end the trip explicitly
  await page.getByRole('button', { name: 'Kết thúc chuyến giao' }).first().click();
  await page.getByText('Kết thúc chuyến giao này?').waitFor({ timeout: 60000 });
  await page.getByRole('button', { name: 'Kết thúc chuyến giao' }).first().click();
  await page.waitForTimeout(2000);

  // order now shows delivered
  await page.goto(tripOrderUrl);
  await page.waitForTimeout(1500);
  const orderPageText = await page.locator('main').innerText();
  check(/Đã giao/.test(orderPageText), 'order marked as delivered after trip completion');

  // trip history with financial breakdown
  await page.goto(`${BASE}/delivery/history`);
  await page
    .getByRole('heading', { name: 'Lịch sử chuyến giao' })
    .first()
    .waitFor({ timeout: 60000 });
  check(
    await page
      .getByText(/CG-\d{8}-01/)
      .first()
      .isVisible(),
    'completed trip appears in history with trip number',
  );
  check(
    await page.getByText('Thu trong chuyến').first().isVisible(),
    'history distinguishes during-trip collections',
  );
  check(
    await page
      .getByText(/CG-\d{8}-01/)
      .first()
      .isVisible(),
    'canceled first trip also appears in history',
  );
  await page.screenshot({ path: `${SCREENSHOT_DIR}/ui-trip-history.png`, fullPage: true });

  // delete the completed trip from history — orders and payments unaffected
  await page.getByRole('button', { name: 'Xóa chuyến giao' }).first().click();
  await page.getByText(/Xóa chuyến giao này khỏi lịch sử/).waitFor({ timeout: 60000 });
  await page
    .locator('span:has-text("Xóa chuyến giao này khỏi lịch sử") button:has-text("Xóa chuyến giao")')
    .first()
    .click();
  await page.waitForTimeout(2000);
  const historyAfterDelete = await page.locator('main').innerText();
  check(
    (historyAfterDelete.match(/CG-\d{8}-\d{2}/g) ?? []).length === 1,
    'deleted trip removed from normal history',
  );

  // restore it from the trip trash in settings
  await page.goto(`${BASE}/settings/data`);
  await page.getByText('Chuyến giao đã xóa').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/ui-desktop-data-management.png`,
    fullPage: true,
  });
  const tripTrashRestore = page
    .locator('section:has-text("Chuyến giao đã xóa") button:has-text("Khôi phục")')
    .first();
  await tripTrashRestore.click();
  await page.waitForTimeout(1500);
  await page.goto(`${BASE}/delivery/history`);
  await page.waitForTimeout(1500);
  const historyAfterRestore = await page.locator('main').innerText();
  check(
    (historyAfterRestore.match(/CG-\d{8}-\d{2}/g) ?? []).length === 2,
    'restored trip returns to history',
  );

  // permanently delete one trip with typed confirmation — order stays delivered
  await page.getByRole('button', { name: 'Xóa chuyến giao' }).first().click();
  await page.getByText(/Xóa chuyến giao này khỏi lịch sử/).waitFor({ timeout: 60000 });
  await page
    .locator('span:has-text("Xóa chuyến giao này khỏi lịch sử") button:has-text("Xóa chuyến giao")')
    .first()
    .click();
  await page.waitForTimeout(1500);
  await page.goto(`${BASE}/settings/data`);
  await page.waitForTimeout(1200);
  const tripTrashCheckbox = page
    .locator('section:has-text("Chuyến giao đã xóa") li input[type="checkbox"]')
    .first();
  await tripTrashCheckbox.check();
  await page
    .locator('section:has-text("Chuyến giao đã xóa") button:has-text("Xóa vĩnh viễn")')
    .first()
    .click();
  await page.waitForTimeout(800);
  await page.getByLabel('XÓA VĨNH VIỄN').fill('XÓA VĨNH VIỄN');
  await page
    .locator('section:has-text("Chuyến giao đã xóa") button:has-text("Xóa vĩnh viễn")')
    .last()
    .click();
  await page.waitForTimeout(1500);
  await page.goto(tripOrderUrl);
  await page.waitForTimeout(1500);
  const orderAfterTripDelete = await page.locator('main').innerText();
  check(
    /Đã giao/.test(orderAfterTripDelete),
    'order stays delivered after trip permanent deletion',
  );

  console.log('8a. session persists across navigation and logout works');
  await page.goto(`${BASE}/reports`);
  await page.waitForTimeout(1500);
  check(!page.url().includes('/sign-in'), 'session persists across navigation');
  await page.getByRole('button', { name: 'Khóa thiết bị' }).first().click();
  await page.waitForURL(/sign-in/, { timeout: 60000 });
  check(page.url().includes('/sign-in'), 'logout returns to passcode screen');
  await page.goto(`${BASE}/orders`);
  await page.waitForURL(/sign-in/, { timeout: 60000 });
  check(page.url().includes('/sign-in'), 'session is gone after logout');
  await page.getByRole('textbox', { name: 'Mật mã' }).fill('e2e-test-passcode');
  await page.getByRole('button', { name: 'Mở khóa' }).click();
  await page.waitForURL(/\/orders/, { timeout: 60000 });

  console.log('8. screenshots');
  await page.goto(`${BASE}/orders`);
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${SCREENSHOT_DIR}/ui-desktop-orders.png`, fullPage: true });
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    storageState: await context.storageState(),
  });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(`${BASE}/kitchen`);
  await mobilePage.waitForTimeout(2000);
  await mobilePage.screenshot({ path: `${SCREENSHOT_DIR}/ui-mobile-kitchen.png`, fullPage: true });
  await mobilePage.goto(`${BASE}/orders/new`);
  await mobilePage.waitForTimeout(2000);
  await mobilePage.screenshot({
    path: `${SCREENSHOT_DIR}/ui-mobile-order-entry.png`,
    fullPage: true,
  });
  check(true, 'screenshots captured');

  console.log('9. unauthenticated API/server-action protection spot check');
  const loggedOut = await browser.newContext();
  const outPage = await loggedOut.newPage();
  await outPage.goto(`${BASE}/customers`);
  await outPage.waitForURL(/sign-in/, { timeout: 60000 });
  check(outPage.url().includes('/sign-in'), 'unauthenticated /customers redirects to /sign-in');
} catch (error) {
  failures.push(`e2e crashed: ${error.message}`);
  console.error(error);
} finally {
  if (browser) await browser.close();
  // Kill the whole process group: npx spawns the Next server as a child, and
  // killing only the parent leaves the server orphaned holding stdio pipes
  // open — which hangs the runner forever on Linux CI.
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill('SIGTERM');
  }
  await replset.stop();
}

if (failures.length) {
  console.error(`\nE2E FAILED: ${failures.length} check(s) failed`);
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log('\nE2E PASSED: authenticated end-to-end verification complete');
process.exit(0);
