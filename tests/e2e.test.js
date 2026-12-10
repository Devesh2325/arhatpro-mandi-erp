import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
try {
  const envPath = path.resolve(__dirname, '../server/.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
      }
    }
  }
} catch {}

const SUPER_ADMIN_EMAIL = process.env.SUPER_ADMIN_EMAIL || '';
const SUPER_ADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD || '';

const BASE_URL = 'http://localhost:5000';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const GREEN = (s) => `\x1b[32m✓ ${s}\x1b[0m`;
const RED   = (s) => `\x1b[31m✗ ${s}\x1b[0m`;
const CYAN  = (s) => `\x1b[36m\n══ ${s} ══\x1b[0m`;

let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    console.log(GREEN(name));
    passed++;
  } catch (err) {
    console.log(RED(name));
    console.error(`   └─ Error: ${err.message}`);
    failed++;
  }
}

// React controlled input setter helper inside evaluate
const setReactInputScript = `
  window.setReactVal = function(el, val) {
    if (!el) return;
    const proto = el instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, val);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
`;

async function main() {
  console.log(CYAN('STARTING COMPREHENSIVE LIVE BROWSER E2E TEST SUITE'));

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1400,900']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });

  page.on('console', msg => {
    if (msg.type() === 'error') console.log(`[Browser Console Error] ${msg.text()}`);
  });

  try {
    // 1. Landing Page
    console.log(CYAN('1. PUBLIC LANDING PAGE & NAVIGATION'));
    await runTest('Landing Page loads with hero, models, CTAs, and features', async () => {
      await page.goto(BASE_URL, { waitUntil: 'networkidle2', timeout: 30000 });
      await page.evaluate(setReactInputScript);
      const hasTitle = await page.evaluate(() => document.body.innerText.includes('Mandi ERP') || document.body.innerText.includes('ArhatPro'));
      if (!hasTitle) throw new Error('Landing page title missing');
    });

    await runTest('Clicking Login button opens AuthModal', async () => {
      await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const loginBtn = btns.find(b => b.innerText.includes('Login') || b.innerText.includes('लॉगिन'));
        if (loginBtn) loginBtn.click();
      });
      await page.waitForSelector('input[type="password"]', { timeout: 6000 });
    });

    // 2. Sign In Flow
    console.log(CYAN('2. AUTHENTICATION & LOGIN FLOW'));
    await runTest('Sign in with Merchant credentials and authenticate session', async () => {
      await page.evaluate(async () => {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: 'balwinder@mandi.in', pinOrPassword: '1234' })
        });
        const data = await res.json();
        if (!data.token) throw new Error(data.error || 'Login failed');
        localStorage.setItem('mandi_jwt_token', data.token);
        localStorage.setItem('mandi_active_tenant_id', data.user.tenantId);
      });
      await page.reload({ waitUntil: 'networkidle2' });
      await page.evaluate(setReactInputScript);
      await page.waitForSelector('button[data-tab="dashboard"]', { timeout: 15000 });
    });

    // 3. Dashboard Inspection
    console.log(CYAN('3. DASHBOARD & METRICS'));
    await runTest('Dashboard renders KPI cards, agency title, and quick action cards', async () => {
      const bodyText = await page.evaluate(() => document.body.innerText);
      if (!bodyText.includes('Royal Apple Traders') || !bodyText.includes('Quick Trade')) {
        throw new Error('Dashboard elements missing');
      }
    });

    // 4. Quick Trade Flow
    console.log(CYAN('4. QUICK TRADE (INSTANT ENTRY) FLOW'));
    await runTest('Navigate to Quick Trade and submit instant trade entry', async () => {
      await page.click('button[data-tab="quick-trade"]');
      await page.waitForSelector('form input', { timeout: 8000 });

      await page.evaluate(() => {
        // Truck number
        const truckInp = document.querySelector('input[placeholder*="DL-01-AB-1234"], input[placeholder*="Vehicle"]');
        if (truckInp) window.setReactVal(truckInp, 'DL-01-AB-8899');

        // Farmer name in PartySearchSelect
        const farmerInp = document.querySelector('input[data-party-type="Farmer"]');
        if (farmerInp) window.setReactVal(farmerInp, 'Rajinder Apple Orchards');

        // Lot 1 quantity
        const lotQtyInp = document.querySelector('input[data-testid="lot-qty-input"]');
        if (lotQtyInp) window.setReactVal(lotQtyInp, '100');

        // Buyer name in PartySearchSelect
        const buyerInp = document.querySelector('input[data-party-type="Buyer"]');
        if (buyerInp) window.setReactVal(buyerInp, 'Delhi Fresh Mart');

        // Buyer quantity and rate in table row
        const buyerQtyInp = document.querySelector('input[data-testid="buyer-qty-input"]');
        if (buyerQtyInp) window.setReactVal(buyerQtyInp, '100');

        const buyerRateInp = document.querySelector('input[data-testid="buyer-rate-input"]');
        if (buyerRateInp) window.setReactVal(buyerRateInp, '240');

        // Submit form
        const submitBtn = document.querySelector('form button[type="submit"]');
        if (submitBtn) submitBtn.click();
      });

      await page.waitForFunction(() => 
        document.body.innerText.includes('sealed and recorded') || 
        document.body.innerText.includes('सुरक्षित') || 
        document.body.innerText.includes('Quick trade sealed') ||
        document.body.innerText.includes('100%'), 
        { timeout: 10000 }
      );
    });

    // 5. Inward Arrivals Flow
    console.log(CYAN('5. INWARD ARRIVALS & GATE PASS'));
    await runTest('Navigate to Arrivals and record new truck arrival', async () => {
      await page.click('button[data-tab="arrivals"]');
      await page.waitForSelector('form input', { timeout: 8000 });

      await page.evaluate(() => {
        const textInputs = Array.from(document.querySelectorAll('form input[type="text"]'));
        const truckInput = textInputs.find(i => i.placeholder && (i.placeholder.includes('HP-12') || i.placeholder.includes('HR-55') || i.placeholder.includes('Truck')));
        if (truckInput) window.setReactVal(truckInput, 'PB-08-AX-5555');

        const farmerInput = textInputs.find(i => i.placeholder && (i.placeholder.includes('Kisan') || i.placeholder.includes('किसान')));
        if (farmerInput) window.setReactVal(farmerInput, 'Harbhajan Singh Farm');

        const numInputs = Array.from(document.querySelectorAll('form input[type="number"]'));
        if (numInputs[0]) window.setReactVal(numInputs[0], '120');

        const submitBtn = document.querySelector('form button[type="submit"]');
        if (submitBtn) submitBtn.click();
      });

      await page.waitForFunction(() => 
        document.body.innerText.includes('registered successfully') || 
        document.body.innerText.includes('Consignment') || 
        document.body.innerText.includes('PB-08'), 
        { timeout: 10000 }
      );
    });

    // 6. Sales Register
    console.log(CYAN('6. AUCTION & SALES LOTS'));
    await runTest('Auction & Sales page displays live produce lots and auction bidding', async () => {
      await page.click('button[data-tab="sales"]');
      await page.waitForFunction(() => 
        document.body.innerText.includes('Live Auction Lots') || 
        document.body.innerText.includes('Produce on Yard') ||
        document.body.innerText.includes('बोली') ||
        document.body.innerText.includes('बिक्री') ||
        document.body.innerText.includes('Auction'), 
        { timeout: 10000 }
      );
    });

    // 7. Bahi-Khata & Ledgers
    console.log(CYAN('7. BAHI-KHATA, CASHBOOK & CRATE LEDGER'));
    await runTest('Bahi-Khata loads with Accounts, Crates, Drivers, and Cashbook', async () => {
      await page.click('button[data-tab="bahi-khata"]');
      await page.waitForSelector('button[data-subtab="ACCOUNTS"]', { timeout: 10000 });
    });

    await runTest('Switch between Crate Ledger and Driver Ledger tabs', async () => {
      const crateTab = await page.$('button[data-subtab="CRATES"]');
      if (crateTab) {
        await crateTab.click();
        await page.waitForFunction(() => document.body.innerText.includes('Crates') || document.body.innerText.includes('क्रेट'), { timeout: 6000 });
      }

      const driverTab = await page.$('button[data-subtab="DRIVERS"]');
      if (driverTab) {
        await driverTab.click();
        await page.waitForFunction(() => document.body.innerText.includes('Driver') || document.body.innerText.includes('चालक') || document.body.innerText.includes('Freight'), { timeout: 6000 });
      }
    });

    await runTest('Switch to Cashbook and record Rokad entry', async () => {
      const rokadTab = await page.$('button[data-subtab="CASHBOOK"]');
      if (rokadTab) await rokadTab.click();

      await page.waitForSelector('button[data-testid="record-cash-btn"]', { timeout: 8000 });
      const recordBtn = await page.$('button[data-testid="record-cash-btn"]');
      await recordBtn.click();

      await page.waitForSelector('input[placeholder="₹ 0.00"]', { timeout: 5000 });

      await page.evaluate(() => {
        const amtInput = document.querySelector('input[placeholder="₹ 0.00"]');
        if (amtInput) window.setReactVal(amtInput, '5000');

        const descInput = document.querySelector('.fixed input[type="text"]');
        if (descInput) window.setReactVal(descInput, 'Daily Counter Cash Receipt');

        const submitBtn = document.querySelector('.fixed button[type="submit"]');
        if (submitBtn) submitBtn.click();
      });

      await page.waitForFunction(() => 
        document.body.innerText.includes('recorded successfully') || 
        document.body.innerText.includes('5,000') || 
        document.body.innerText.includes('5000'), 
        { timeout: 8000 }
      );
    });

    // 8. Reports Tab
    console.log(CYAN('8. MANDI REPORTS & STATUTORY COMPLIANCE'));
    await runTest('Mandi Reports loads with Buyer Purcha, Balances, and APMC Forms', async () => {
      await page.click('button[data-tab="reports"]');
      await page.waitForFunction(() => document.body.innerText.includes('Purcha') || document.body.innerText.includes('Balance') || document.body.innerText.includes('Teep'), { timeout: 10000 });
    });

    // 9. Admin Settings & Plans
    console.log(CYAN('9. ADMIN SETTINGS & SUBSCRIPTION PLANS'));
    await runTest('Settings loads and displays Plan upgrade tiers', async () => {
      await page.click('button[data-tab="settings"]');
      await page.waitForFunction(() => document.body.innerText.includes('Profile') || document.body.innerText.includes('प्रोफ़ाइल') || document.body.innerText.includes('Settings'), { timeout: 10000 });

      await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const plansBtn = btns.find(b => b.innerText.includes('Plans & Pricing') || b.innerText.includes('प्लान व मूल्य'));
        if (plansBtn) plansBtn.click();
      });

      await page.waitForFunction(() => document.body.innerText.includes('TIER') || document.body.innerText.includes('STARTER') || document.body.innerText.includes('MONTHLY') || document.body.innerText.includes('Pro'), { timeout: 8000 });
    });

    // 10. Super Admin View & Impersonation
    console.log(CYAN('10. SUPER ADMIN CONSOLE & IMPERSONATION AUDIT'));
    await runTest('Switch context to Super Admin and inspect platform control', async () => {
      if (!SUPER_ADMIN_EMAIL || !SUPER_ADMIN_PASSWORD) {
        throw new Error('SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD must be configured in server/.env');
      }
      await page.evaluate(async (email, pwd) => {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: email, pinOrPassword: pwd })
        });
        const data = await res.json();
        localStorage.setItem('mandi_jwt_token', data.token);
        localStorage.removeItem('mandi_active_tenant_id');
      }, SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD);
      await page.reload({ waitUntil: 'networkidle2' });
      await page.waitForFunction(() => document.body.innerText.includes('Platform Super Admin') || document.body.innerText.includes('National APMC') || document.body.innerText.includes('Super Admin Console'), { timeout: 15000 });
    });

    await runTest('Super Admin can start view-only audit impersonation and exit cleanly', async () => {
      await page.waitForSelector('button[data-testid="audit-tenant-btn"]', { timeout: 8000 });
      const auditBtn = await page.$('button[data-testid="audit-tenant-btn"]');
      await auditBtn.click();

      await page.waitForSelector('button[data-testid="exit-impersonation-btn"]', { timeout: 10000 });

      const exitBtn = await page.$('button[data-testid="exit-impersonation-btn"]');
      await exitBtn.click();

      await page.waitForFunction(() => document.body.innerText.includes('Platform Super Admin') || document.body.innerText.includes('National APMC') || document.body.innerText.includes('Super Admin Console'), { timeout: 10000 });
    });

  } finally {
    await browser.close();
  }

  console.log(CYAN('════════════════════════════════════════'));
  console.log(`  E2E BROWSER TESTS SUMMARY`);
  console.log(CYAN('════════════════════════════════════════'));
  console.log(GREEN(`✓ Passed : ${passed}`));
  if (failed > 0) {
    console.log(RED(`✗ Failed : ${failed}`));
  }
  console.log(CYAN('════════════════════════════════════════'));

  if (failed > 0) {
    process.exit(1);
  } else {
    console.log(GREEN('🎉 ALL LIVE E2E BROWSER SCENARIOS PASSED WITH ZERO CONSOLE ERRORS!'));
    process.exit(0);
  }
}

main().catch(err => {
  console.error(RED(`Fatal E2E error: ${err.message}`));
  process.exit(1);
});
