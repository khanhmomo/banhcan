import { launchBrowser, signIn } from './qa-lib.mjs';
import { MongoClient } from 'mongodb';
import fs from 'node:fs';

const base = 'http://localhost:3199';
const uri = fs.readFileSync('.qa-replset-uri', 'utf8').trim();
const browser = await launchBrowser();
const failures = [];
function check(name, cond) {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`);
  if (!cond) failures.push(name);
}

const { storageState } = await signIn(browser);
const page = await (
  await browser.newContext({ viewport: { width: 390, height: 844 }, storageState })
).newPage();

// pick the first customer in the list
await page.goto(`${base}/customers`);
await page.waitForLoadState('networkidle');
const hrefs = await page
  .locator('a[href^="/customers/"]')
  .evaluateAll((els) =>
    els
      .map((e) => e.getAttribute('href'))
      .filter((h) => /\/customers\/[a-f0-9]{24}$/.test(h ?? '')),
  );
if (!hrefs.length) {
  console.log('FAIL no customers in list');
  process.exit(1);
}
const firstCustomer = page.locator(`a[href="${hrefs[0]}"]`).first();
const customerName =
  (await firstCustomer.locator('p, span, div').first().textContent())?.trim() || '';
await firstCustomer.click();
await page.waitForURL(`**${hrefs[0]}`, { timeout: 10000 });
await page.waitForLoadState('networkidle');
const customerUrl = `${base}${hrefs[0]}`;
console.log('customer:', customerName, customerUrl);

// delete panel present
const deleteBtn = page.getByRole('button', { name: 'Xóa khách hàng' });
check('delete button visible on detail page', await deleteBtn.isVisible());
await deleteBtn.click();
await page.waitForTimeout(400);
// confirmation copy mentions orders unaffected
const confirmText = await page.locator('text=thùng rác').first().isVisible();
check('confirmation panel opens with trash explanation', confirmText);
await page.screenshot({ path: 'artifacts/qa-scan/customer-delete-confirm.png' });

// confirm deletion
await page.getByRole('button', { name: 'Xóa khách hàng', exact: true }).last().click();
await page.waitForURL(`${base}/customers`, { timeout: 10000 });
await page.waitForLoadState('networkidle');

// customer gone from list
const stillListed = await page.locator(`a[href="${new URL(customerUrl).pathname}"]`).count();
check('customer removed from /customers list', stillListed === 0);

// detail page now 404s
await page.goto(customerUrl);
await page.waitForLoadState('networkidle');
const notFound = await page
  .locator('text=/không|404|not found/i')
  .first()
  .isVisible()
  .catch(() => false);
check('deleted customer detail page 404s', notFound);

// search does not find them
await page.goto(`${base}/customers`);
await page.waitForLoadState('networkidle');
const searchInput = page.locator('input[type="search"], input[placeholder*="Tìm"]').first();
await searchInput.fill(customerName.split(' ')[0]);
await page.waitForTimeout(600);
const searchHit = await page.locator(`a[href="${new URL(customerUrl).pathname}"]`).count();
check('deleted customer excluded from search', searchHit === 0);

// order creation customer search excludes them — covered by integration test; skip UI

// trash shows the customer
await page.goto(`${base}/settings/data`);
await page.waitForLoadState('networkidle');
const trashRow = page.locator(`text=${customerName.split(' ')[0]}`).first();
check('customer appears in trash section', await trashRow.isVisible());
await page.screenshot({ path: 'artifacts/qa-scan/customer-trash.png' });

// restore
const section = page.locator('section', { hasText: 'Khách hàng đã xóa' });
await section.getByRole('button', { name: 'Khôi phục' }).first().click();
await page.waitForTimeout(1500);
await page.goto(`${base}/customers`);
await page.waitForLoadState('networkidle');
const restoredListed = await page.locator(`a[href="${new URL(customerUrl).pathname}"]`).count();
check('restored customer back in list', restoredListed > 0);

// delete again → permanent delete from trash
await page.goto(customerUrl);
await page.waitForLoadState('networkidle');
await page.getByRole('button', { name: 'Xóa khách hàng' }).click();
await page.waitForTimeout(400);
await page.getByRole('button', { name: 'Xóa khách hàng', exact: true }).last().click();
await page.waitForURL(`${base}/customers`, { timeout: 10000 });

await page.goto(`${base}/settings/data`);
await page.waitForLoadState('networkidle');
const section2 = page.locator('section', { hasText: 'Khách hàng đã xóa' });
await section2.getByRole('button', { name: 'Xóa vĩnh viễn' }).first().click();
await page.waitForTimeout(400);
// typed confirmation required — button disabled before typing
const permBtn = section2.locator('div').getByRole('button', { name: 'Xóa vĩnh viễn' }).last();
check('permanent delete requires typed confirmation', await permBtn.isDisabled());
await section2.locator('input').fill('XÓA VĨNH VIỄN');
await page.waitForTimeout(300);
await permBtn.click();
await page.waitForTimeout(1500);

// verify at database level: customer gone entirely
const client = new MongoClient(uri);
await client.connect();
const docs = await client
  .db('banhcan_qaenv')
  .collection('customers')
  .find({ displayName: customerName })
  .toArray();
check('customer permanently removed from database', docs.length === 0);
// and their orders retain snapshots
const orders = await client
  .db('banhcan_qaenv')
  .collection('orders')
  .find({ 'customerSnapshot.displayName': customerName })
  .toArray();
console.log(`orders with snapshot retained: ${orders.length}`);
await client.close();

await page.screenshot({ path: 'artifacts/qa-scan/customer-trash-after.png' });
await browser.close();
console.log(failures.length ? `FAILURES: ${failures.join(', ')}` : 'ALL PASS');
process.exit(failures.length ? 1 : 0);
