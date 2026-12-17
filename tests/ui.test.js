/**
 * Browser checks of the signed-in app and the website (real Chrome, via puppeteer-core).
 *  - every menu item opens its screen with the right title and no page errors; F-keys work
 *  - Today: tiles, the week's sales chart, units by name, the farmer card shows sold lots
 *    whose patti is not made yet
 *  - Ctrl+K search opens a buyer's khata, a farmer's account, a stock lot
 *  - Hindi: produce names in Hindi (from the produce list), Hindi text loads
 *  - light / dark toggle; phone layout opens the menu drawer
 *  - website: How it works section, blog list
 *
 * Run with:  node tests/ui.test.js
 * Prereq:    Server on http://localhost:5000 serving the built client (npm run build), started on a
 *            copy of the database; Chrome installed (CHROME_PATH to override the path).
 *            Without Chrome the checks are skipped.
 */
import fs from 'fs';

const BASE = process.env.UI_BASE_URL || 'http://localhost:5000';
const API = `${BASE}/api`;
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
let passed = 0, failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`\x1b[32m✓ ${name}\x1b[0m`);
    passed++;
  } catch (err) {
    console.log(`\x1b[31m✗ ${name}\x1b[0m\n   └─ ${err.message}`);
    failed++;
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'Assertion failed'); }
const done = () => {
  console.log(`\n${'─'.repeat(40)}\nPassed: ${passed}  Failed: ${failed}  Total: ${passed + failed}`);
  process.exit(failed ? 1 : 0);
};

if (!fs.existsSync(CHROME_PATH)) {
  console.log(`SKIP UI tests: Chrome not found at ${CHROME_PATH} (set CHROME_PATH)`);
  done();
}
const { default: puppeteer } = await import('puppeteer-core');

const call = async (method, path, body, token) => {
  const r = await fetch(`${API}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${j.error || ''}`);
  return j;
};
const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

// One agency with a little of today's work
let token, lotId;
console.log('\n══ Setup ══');
await test('An agency with produce, an entry kept in stock and a sale', async () => {
  const s = await call('POST', '/auth/signup', { firmName: 'UI Check Fruits', proprietor: 'Suresh Yadav', phone: `7${String(Date.now()).slice(-9)}`, pin: '4321' });
  token = s.token;
  assert(s.user.name === 'Suresh Yadav', `owner name saved as "${s.user.name}"`);
  await call('POST', `/tenants/${s.tenantId}/setup`, { crops: ['banana', 'apple'], mandiName: 'Azadpur', shopNo: 'Shop 7' }, token);
  const e = await call('POST', '/trade/quick-trade', { entryDate: today, commodity: 'Banana', farmerName: 'Gurmel Singh', truckNo: 'PB-10-AB-1111', lots: [{ quantity: 120 }], sellLater: true }, token);
  lotId = e.lotId;
  await call('POST', `/trade/lots/${encodeURIComponent(e.lotId)}/split`, { buyerName: 'Sharma Fruits', quantity: 70, rate: 310, paymentMode: 'Credit (7 Days)', entryDate: today }, token);
});
if (!token) done();

const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') pageErrors.push(m.text()); });

const open = async ({ lang = 'en', mode = 'light' } = {}) => {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate((tk, l, m) => {
    localStorage.setItem('mandi_jwt_token', tk);
    localStorage.setItem('mandi_lang', l);
    localStorage.setItem('mandi_color_mode', m);
    localStorage.setItem('mandi_start_hidden', '1');
  }, token, lang, mode);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('aside [data-tab="dashboard"]', { timeout: 20000 });
  await page.waitForSelector('[data-sales-trend]', { timeout: 20000 });
  // Tiles show "…" until the day's numbers have loaded
  await page.waitForFunction(() => {
    const tiles = [...document.querySelectorAll('[data-tile]')];
    return tiles.length && tiles.every(el => !el.innerText.includes('…'));
  }, { timeout: 20000 });
  await new Promise(r => setTimeout(r, 500));
};
const text = (sel) => page.$eval(sel, el => el.innerText.trim());
const texts = (sel) => page.$$eval(sel, els => els.map(el => el.innerText.trim()));

console.log('\n══ Menu ══');
await test('Every menu item opens its screen, with its name as the page title', async () => {
  await open();
  const items = await page.$$eval('aside [data-tab]', els => els.map(el => ({ id: el.dataset.tab, label: el.innerText.split('\n')[0].trim() })));
  assert(items.length === 8, `menu items: ${items.length}`);
  for (const item of items) {
    await page.click(`aside [data-tab="${item.id}"]`);
    await new Promise(r => setTimeout(r, 900));
    const title = await text('[data-page-title]');
    assert(title.startsWith(item.label), `${item.id}: title "${title}", menu "${item.label}"`);
    const current = await page.$eval(`aside [data-tab="${item.id}"]`, el => el.getAttribute('aria-current'));
    assert(current === 'page', `${item.id} not marked as the open page`);
  }
  assert(!pageErrors.length, `page errors: ${pageErrors.slice(0, 3).join(' | ')}`);
});

await test('F-keys move between screens', async () => {
  await page.click('aside [data-tab="dashboard"]');
  await page.keyboard.press('F2');
  await new Promise(r => setTimeout(r, 700));
  const newEntry = await page.$eval('aside [data-tab="quick-trade"]', el => el.getAttribute('aria-current'));
  assert(newEntry === 'page', 'F2 did not open New Entry');
  await page.keyboard.press('F8');
  await new Promise(r => setTimeout(r, 700));
  assert(await page.$eval('aside [data-tab="rokad"]', el => el.getAttribute('aria-current')) === 'page', 'F8 did not open Cash & Bank');
});

console.log('\n══ Quick search (Ctrl+K) ══');
const inputValues = () => page.$$eval('main input', els => els.map(el => el.value));
const searchFor = async (term, kind) => {
  await page.keyboard.down('Control');
  await page.keyboard.press('k');
  await page.keyboard.up('Control');
  await page.waitForSelector('[data-quick-search] input', { timeout: 5000 });
  await page.type('[data-quick-search] input', term);
  await page.waitForSelector(`[data-quick-search] [data-result-kind="${kind}"]`, { timeout: 8000 });
  await page.click(`[data-quick-search] [data-result-kind="${kind}"]`);
  await new Promise(r => setTimeout(r, 1500));
  assert(!(await page.$('[data-quick-search]')), 'search box did not close');
};
await test('Ctrl+K finds a buyer and opens their khata', async () => {
  await open();
  await searchFor('sharma', 'buyer');
  assert(await page.$eval('aside [data-tab="bahi-khata"]', el => el.getAttribute('aria-current')) === 'page', 'udhaar screen not open');
  const values = await inputValues();
  assert(values.includes('Sharma Fruits'), `list not filtered: ${values.join(' | ')}`);
  assert(/Sharma Fruits/.test(await text('[role="dialog"]')), 'khata (statement) not open');
  await page.keyboard.press('Escape');
});
await test('Ctrl+K finds a farmer and a stock lot', async () => {
  await open();
  await searchFor('gurmel', 'farmer');
  assert(await page.$eval('aside [data-tab="kisan-patti"]', el => el.getAttribute('aria-current')) === 'page', 'farmer screen not open');
  assert((await inputValues()).includes('Gurmel Singh'), 'farmer list not filtered');
  await searchFor('PB-10', 'lot');
  assert(await page.$eval('aside [data-tab="sales"]', el => el.getAttribute('aria-current')) === 'page', 'sales screen not open');
  assert((await inputValues()).includes(lotId), `lot not filtered: ${(await inputValues()).join(' | ')}`);
  assert(!pageErrors.length, `page errors: ${pageErrors.slice(0, 3).join(' | ')}`);
});

console.log('\n══ Udhaar reminders ══');
await test('The reminder list opens WhatsApp for a buyer with the amount and ticks them off', async () => {
  await open();
  await page.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
  await page.click('aside [data-tab="bahi-khata"]');
  await page.waitForSelector('[data-subtab="AGING"]', { timeout: 10000 });
  await page.click('[data-subtab="AGING"]');
  await page.waitForSelector('[data-open-reminders]:not([disabled])', { timeout: 10000 });
  await page.click('[data-open-reminders]');
  await page.waitForSelector('[data-reminder-list]', { timeout: 5000 });
  // Today's credit sale is not overdue yet: it shows under "everyone"
  await page.click('[data-reminder-filter="all"]');
  await page.waitForSelector('[data-reminder-send]', { timeout: 5000 });
  assert(/Sharma Fruits/.test(await text('[data-reminder-list]')), 'buyer not in the list');
  await page.click('[data-reminder-send]');
  await new Promise(r => setTimeout(r, 300));
  const opened = await page.evaluate(() => window.__opened);
  assert(opened.length === 1 && opened[0].startsWith('https://wa.me/'), `opened: ${opened.join(' ')}`);
  const msg = decodeURIComponent(opened[0].split('text=')[1] || '');
  // The udhaar is the bill total (sale + charges), as in the khata
  assert(/Sharma Fruits/.test(msg) && /₹2\d,\d{3}\.\d\d Dr/.test(msg), `message: ${msg}`);
  assert(/^1 of 1/.test(await text('[data-reminder-progress]')), 'not ticked off');
  await page.keyboard.press('Escape');
});

console.log('\n══ Today ══');
await test('Tiles show today\'s numbers with the produce unit', async () => {
  await open();
  const tiles = await texts('[data-tile]');
  const sold = tiles.find(x => x.includes('21,700'));
  assert(sold, `sold tile: ${tiles.join(' / ')}`);
  assert(/120 crates/.test(tiles[0]), `came-in tile: ${tiles[0]}`);
  assert(/50 crates/.test(tiles[3]), `stock tile: ${tiles[3]}`);
});

await test('The week\'s chart has seven days, today with its sales', async () => {
  const days = await page.$$eval('[data-chart-day]', els => els.map(el => el.getAttribute('aria-label')));
  assert(days.length === 7, `days: ${days.length}`);
  assert(/21,700/.test(days[6]), `today: ${days[6]}`);
});

await test('Sold lots without a patti show on the farmer card', async () => {
  const note = await text('[data-patti-pending]');
  assert(/21,700/.test(note) && /1/.test(note), `note: ${note}`);
});

await test('The sidebar shows the owner\'s name, not the firm in brackets', async () => {
  const aside = await text('aside');
  assert(aside.includes('Suresh Yadav') && !aside.includes('Suresh Yadav ('), 'owner name in the sidebar');
});

console.log('\n══ Hindi, dark mode, phone ══');
await test('In Hindi, produce shows its Hindi name and the menu is in Hindi', async () => {
  await open({ lang: 'hi' });
  const stock = await text('[data-tile="stock"]');
  assert(/\u0915\u094d\u0930\u0947\u091f/.test(stock), `stock tile unit not Hindi: ${stock}`); // "crate" in Hindi
  const activity = await text('[data-activity]');
  assert(/\u0915\u0947\u0932\u093e/.test(activity), `activity without Hindi produce name: ${activity}`); // "banana" in Hindi
  const menu = await text('aside [data-tab="dashboard"]');
  assert(/[\u0900-\u097F]/.test(menu), `menu not Hindi: ${menu}`);
});

await test('The light / dark button switches the look', async () => {
  await open({ mode: 'light' });
  assert(!(await page.$eval('html', el => el.classList.contains('dark'))), 'dark in light mode');
  await page.click('[data-colormode-toggle]');
  await new Promise(r => setTimeout(r, 300));
  assert(await page.$eval('html', el => el.classList.contains('dark')), 'toggle did not switch to dark');
  await page.click('[data-colormode-toggle]');
});

await test('On a phone the menu opens as a drawer', async () => {
  await page.setViewport({ width: 390, height: 844 });
  await open();
  const hiddenBefore = await page.$eval('aside', el => el.getBoundingClientRect().right <= 0);
  assert(hiddenBefore, 'menu visible before opening');
  await page.click('header button');
  await new Promise(r => setTimeout(r, 500));
  const shown = await page.$eval('aside', el => el.getBoundingClientRect().left >= 0);
  assert(shown, 'menu did not open');
  await page.click('aside [data-sidebar-search]');
  await page.waitForSelector('[data-quick-search] input', { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.setViewport({ width: 1400, height: 900 });
});

console.log('\n══ Website ══');
await test('The home page and blog open for visitors', async () => {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#how', { timeout: 20000 });
  await page.goto(`${BASE}/blog`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('a[href^="/blog/"]', { timeout: 20000 });
  assert(!pageErrors.length, `page errors: ${pageErrors.slice(0, 3).join(' | ')}`);
});

await browser.close();
done();
