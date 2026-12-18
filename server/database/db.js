const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const bcrypt = require('bcryptjs');
const { Pool, types } = require('pg');

// Parse PostgreSQL NUMERIC/DECIMAL (OID 1700) and BIGINT (OID 20) as JS Numbers
types.setTypeParser(1700, val => (val === null ? null : parseFloat(val)));
types.setTypeParser(20, val => (val === null ? null : parseInt(val, 10)));

const connectionString = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
let isPostgres = !!connectionString;

let pgPool = null;
let sqliteDb = null;

function initSqlite() {
  if (sqliteDb) return true;
  try {
    const sqlite3 = require('sqlite3').verbose();
    // On Vercel / Lambda, /var/task is read-only; only /tmp is writable
    // SQLITE_PATH lets tests and local tools point at a copy of the database
    const dbDir = process.env.VERCEL ? '/tmp' : __dirname;
    const dbPath = process.env.SQLITE_PATH ? path.resolve(process.env.SQLITE_PATH) : path.resolve(dbDir, 'mandi.sqlite');
    sqliteDb = new sqlite3.Database(dbPath);
    isPostgres = false;
    console.log(`📦 Connected to Local SQLite Database (${dbPath})`);
    if (process.env.VERCEL) {
      console.warn('⚠️ No working DATABASE_URL: using a temporary SQLite file in /tmp. Every serverless instance has its own copy and it is wiped on restart, so accounts and data will disappear. Set DATABASE_URL (Supabase/Postgres) in the Vercel project settings.');
    }
    return true;
  } catch (err) {
    console.error('⚠️ SQLite is not available in this environment:', err.message);
    sqliteDb = null;
    return false;
  }
}

if (isPostgres) {
  try {
    pgPool = new Pool({
      connectionString,
      ssl: connectionString.includes('localhost') ? false : { rejectUnauthorized: false },
      max: 5,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 10000
    });
    console.log('⚡ Attempting connection to PostgreSQL Database');
  } catch (poolErr) {
    console.error('⚠️ Error initializing PostgreSQL pool:', poolErr.message);
    initSqlite();
  }
} else {
  initSqlite();
}

// Convert SQLite ? placeholders to PostgreSQL $1, $2, etc.
function toPgSql(sql) {
  let idx = 1;
  return sql.replace(/\?/g, () => `$${idx++}`);
}

// Normalize SQL DDL types for PostgreSQL
function normalizeDdl(sql) {
  if (!isPostgres) return sql;
  return sql
    .replace(/\bDATETIME\b/gi, 'TIMESTAMPTZ')
    .replace(/\bREAL\b/gi, 'NUMERIC')
    .replace(/\bPRAGMA foreign_keys = ON;?\b/gi, '');
}

const { AsyncLocalStorage } = require('async_hooks');

// Ensure schema is auto-initialized on first execution (critical for Vercel Serverless).
// Every request waits for the one in-flight initialization; only queries issued by
// initSchema itself (marked through initStorage) skip the wait.
let schemaInitialized = false;
let schemaInitPromise = null;
const initStorage = new AsyncLocalStorage();
async function ensureSchema() {
  if (schemaInitialized || initStorage.getStore()) return;
  return initSchema();
}

// Only a broken connection (Supabase pooler "Tenant or user not found", DNS failure,
// pooler internal error) may switch to the local SQLite fallback — never an ordinary
// SQL error that happens to mention a "tenants" table or column.
function isPgConnectionFailure(err) {
  return /Tenant or user not found/i.test(err.message || '') || err.code === 'ENOTFOUND' || (err.message || '').includes('ENOTFOUND') || err.code === 'XX000';
}

// ───────────── Transactions ─────────────
// withTransaction(fn) runs fn so that every query/queryOne/run inside it (including in
// helpers it calls) uses one transaction: all writes commit together or none do.
const txStorage = new AsyncLocalStorage();

// SQLite has a single connection, so transactions are queued, and work outside a
// transaction waits until the running one finishes instead of joining it by accident.
let sqliteTxTail = Promise.resolve();

function sqliteExec(sql) {
  return new Promise((resolve, reject) => {
    sqliteDb.run(sql, [], (err) => (err ? reject(err) : resolve()));
  });
}

async function withTransaction(fn) {
  await ensureSchema();
  const current = txStorage.getStore();
  if (current) return fn(); // already inside a transaction: join it

  if (isPostgres && pgPool) {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const result = await txStorage.run({ pgClient: client }, fn);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { /* connection already broken */ }
      throw err;
    } finally {
      client.release();
    }
  }

  if (!sqliteDb && !initSqlite()) throw new Error('Database unavailable.');
  const previous = sqliteTxTail;
  let release;
  sqliteTxTail = new Promise((resolve) => { release = resolve; });
  await previous;
  try {
    await sqliteExec('BEGIN IMMEDIATE');
    try {
      const result = await txStorage.run({ sqlite: true }, fn);
      await sqliteExec('COMMIT');
      return result;
    } catch (err) {
      try { await sqliteExec('ROLLBACK'); } catch { /* nothing to roll back */ }
      throw err;
    }
  } finally {
    release();
  }
}

// Wait for a running SQLite transaction before using the shared connection outside it.
async function waitForSqliteTx() {
  if (!txStorage.getStore()) await sqliteTxTail;
}

function txPgClient() {
  const store = txStorage.getStore();
  return store && store.pgClient ? store.pgClient : null;
}

// Promisified query helper (SELECT)
async function query(sql, params = []) {
  await ensureSchema();
  const txClient = txPgClient();
  if (txClient) {
    const res = await txClient.query(toPgSql(sql), params);
    return res.rows;
  }
  if (isPostgres && pgPool) {
    try {
      const res = await pgPool.query(toPgSql(sql), params);
      return res.rows;
    } catch (err) {
      if (isPgConnectionFailure(err)) {
        const ok = initSqlite();
        if (ok) {
          isPostgres = false;
          return query(sql, params);
        }
      }
      console.error('Database Query Error:', err.message);
      throw new Error('Database query failed.');
    }
  }
  if (!sqliteDb) {
    const ok = initSqlite();
    if (!ok) {
      throw new Error('Database unavailable.');
    }
  }
  await waitForSqliteTx();
  return new Promise((resolve, reject) => {
    sqliteDb.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

// Promisified single row query helper (SELECT LIMIT 1)
async function queryOne(sql, params = []) {
  await ensureSchema();
  const txClient = txPgClient();
  if (txClient) {
    const res = await txClient.query(toPgSql(sql), params);
    return res.rows[0] || null;
  }
  if (isPostgres && pgPool) {
    try {
      const res = await pgPool.query(toPgSql(sql), params);
      return res.rows[0] || null;
    } catch (err) {
      if (isPgConnectionFailure(err)) {
        const ok = initSqlite();
        if (ok) {
          isPostgres = false;
          return queryOne(sql, params);
        }
      }
      console.error('Database QueryOne Error:', err.message);
      throw new Error('Database query failed.');
    }
  }
  if (!sqliteDb) {
    const ok = initSqlite();
    if (!ok) {
      throw new Error('Database unavailable.');
    }
  }
  await waitForSqliteTx();
  return new Promise((resolve, reject) => {
    sqliteDb.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

// Promisified run helper (INSERT, UPDATE, DELETE)
async function run(sql, params = []) {
  const txClient = txPgClient();
  if (txClient) {
    const res = await txClient.query(toPgSql(normalizeDdl(sql).trim()), params);
    return { lastID: null, changes: res.rowCount };
  }
  if (isPostgres && pgPool) {
    const cleanSql = normalizeDdl(sql).trim();
    if (!cleanSql || cleanSql.toUpperCase().startsWith('PRAGMA')) {
      return { lastID: null, changes: 0 };
    }
    try {
      const res = await pgPool.query(toPgSql(cleanSql), params);
      return { lastID: null, changes: res.rowCount };
    } catch (err) {
      if (isPgConnectionFailure(err)) {
        const ok = initSqlite();
        if (ok) {
          isPostgres = false;
          return run(sql, params);
        }
      }
      console.error('Database Run Error:', err.message);
      throw new Error('Database operation failed.');
    }
  }
  if (!sqliteDb) {
    const ok = initSqlite();
    if (!ok) {
      throw new Error('Database unavailable.');
    }
  }
  await waitForSqliteTx();
  return new Promise((resolve, reject) => {
    sqliteDb.run(sql, params, function(err) {
      if (err) reject(err);
      else resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

// The full setup below is about 190 statements. On Vercel every cold start ran all of them against
// Supabase (often in another region), which took long enough for the first requests to fail, and the
// app then signed people out. Now the setup records a fingerprint of its own code when it finishes;
// a later start whose code has the same fingerprint skips it with a single query. Any change to the
// setup or seed / migration code changes the fingerprint, so the full setup runs again by itself.
// SCHEMA_FULL_INIT=1 forces the full setup on every start.
const crypto = require('crypto');
let schemaFingerprintCache = null;
function schemaFingerprint() {
  if (!schemaFingerprintCache) {
    const source = [initSchema, seedInitialData, migrateLegacyPlans, migratePlaintextPasswords, migratePhase2Data, seedStarterBlogPosts, migrateOwnerNames, migrateFarmerPartyLinks, migrateExtrasAccess, normalizeDdl]
      .map(fn => fn.toString()).join('\n');
    schemaFingerprintCache = 'schema:' + crypto.createHash('sha256').update(source).digest('hex').slice(0, 24);
  }
  return schemaFingerprintCache;
}

async function schemaUpToDate() {
  if (['1', 'true', 'yes'].includes(String(process.env.SCHEMA_FULL_INIT || '').trim().toLowerCase())) return false;
  try {
    const row = await queryOne(`SELECT id FROM app_migrations WHERE id = ?`, [schemaFingerprint()]);
    return !!row;
  } catch {
    return false; // no app_migrations table yet: a new database
  }
}

async function recordSchemaFingerprint() {
  try {
    await run(`DELETE FROM app_migrations WHERE id LIKE 'schema:%' AND id <> ?`, [schemaFingerprint()]);
    await run(`INSERT INTO app_migrations (id, applied_at) VALUES (?, ?)`, [schemaFingerprint(), new Date().toISOString()]);
  } catch {
    // Another instance recorded it at the same moment
  }
}

// Initialize Relational SQL Schema
async function initSchema() {
  if (schemaInitialized || initStorage.getStore()) return;
  // Concurrent callers (e.g. several requests on a cold serverless instance) share one run
  if (schemaInitPromise) return schemaInitPromise;
  schemaInitPromise = initStorage.run(true, async () => {
    try {
      if (await schemaUpToDate()) {
        // Same code as the last full setup: nothing to create or migrate
        await resetSuperAdminFromEnv();
        schemaInitialized = true;
        return;
      }
      await run(`PRAGMA foreign_keys = ON;`);

  // 1. Tenants (Agencies)
  await run(`
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      firm_name TEXT NOT NULL,
      hindi_name TEXT,
      tagline TEXT,
      proprietor TEXT NOT NULL,
      shop_no TEXT NOT NULL,
      mandi_name TEXT NOT NULL,
      apmc_license_no TEXT NOT NULL,
      gstin TEXT,
      phone TEXT NOT NULL,
      bank_name TEXT,
      account_no TEXT,
      ifsc TEXT,
      upi_id TEXT,
      standard_commission REAL DEFAULT 2.5,
      palledari_rate_per_box REAL DEFAULT 12,
      stationery_charges REAL DEFAULT 15,
      bill_format TEXT DEFAULT 'thermal',
      bill_disclaimer TEXT,
      logo_icon TEXT DEFAULT '🍎',
      theme_color TEXT DEFAULT 'emerald',
      status TEXT DEFAULT 'Active',
      owner_user_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // 2. Subscriptions
  await run(`
    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      plan TEXT DEFAULT 'Monthly', -- Monthly, Yearly, Enterprise
      status TEXT DEFAULT 'Active', -- Active, Suspended, Expired
      valid_until DATE,
      price REAL DEFAULT 1999,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 3. Users & Staff
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      tenant_id TEXT,
      name TEXT NOT NULL,
      email TEXT,
      phone TEXT NOT NULL UNIQUE,
      pin TEXT NOT NULL,
      password TEXT,
      role TEXT NOT NULL, -- super_admin, shop_admin, munshi, accountant
      role_label TEXT,
      permissions TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE SET NULL
    );
  `);

  // 4. Commodities
  await run(`
    CREATE TABLE IF NOT EXISTS commodities (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name_en TEXT NOT NULL,
      name_hi TEXT,
      category TEXT DEFAULT 'Fruit',
      default_unit TEXT DEFAULT 'Box (20kg)',
      unit_weight_kg REAL DEFAULT 20,
      tare_deduction_kg REAL DEFAULT 1.0,
      standard_commission_pct REAL DEFAULT 2.5,
      palledari_rate_per_unit REAL DEFAULT 10,
      active INTEGER DEFAULT 1,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 5. Parties (Farmers & Buyers)
  await run(`
    CREATE TABLE IF NOT EXISTS parties (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      short_code TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL, -- Farmer, Buyer
      mobile TEXT NOT NULL,
      address TEXT,
      credit_limit REAL DEFAULT 0,
      current_balance REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 6. Inward Arrivals (Trucks)
  await run(`
    CREATE TABLE IF NOT EXISTS arrivals (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      date DATE NOT NULL,
      time TEXT NOT NULL,
      truck_no TEXT NOT NULL,
      driver_name TEXT,
      driver_phone TEXT,
      farmer_name TEXT NOT NULL,
      farmer_phone TEXT,
      farmer_location TEXT,
      commodity TEXT NOT NULL,
      variety TEXT,
      quantity INTEGER NOT NULL,
      unit TEXT DEFAULT 'Box (20kg)',
      total_freight REAL DEFAULT 0,
      freight_advance_paid REAL DEFAULT 0,
      freight_balance REAL DEFAULT 0,
      arrival_rate REAL DEFAULT 0,
      total_arrival_amount REAL DEFAULT 0,
      unloading_palledari REAL DEFAULT 0,
      status TEXT DEFAULT 'Ready for Sale',
      transferred_to_lot INTEGER DEFAULT 0,
      lot_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 7. Sales Lots
  await run(`
    CREATE TABLE IF NOT EXISTS sales_lots (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      arrival_id TEXT,
      commodity_name TEXT NOT NULL,
      variety TEXT,
      farmer_name TEXT,
      farmer_location TEXT,
      farmer_phone TEXT,
      total_quantity INTEGER NOT NULL,
      remaining_quantity INTEGER NOT NULL,
      unit TEXT DEFAULT 'Box (20kg)',
      grade TEXT DEFAULT 'Grade A',
      arrival_rate REAL DEFAULT 0,
      reserve_price REAL,
      current_bid REAL,
      highest_bidder TEXT,
      bids_count INTEGER DEFAULT 0,
      status TEXT DEFAULT 'live', -- live, sold
      truck_no TEXT,
      freight_advance_paid REAL DEFAULT 0,
      palledari_per_unit REAL DEFAULT 12,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 8. Split Sales (Multi-Buyer Sales)
  await run(`
    CREATE TABLE IF NOT EXISTS split_sales (
      id TEXT PRIMARY KEY,
      lot_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      sale_code TEXT,
      buyer_name TEXT NOT NULL,
      buyer_contact TEXT,
      quantity INTEGER NOT NULL,
      rate REAL NOT NULL,
      arrival_rate REAL DEFAULT 0,
      gross_amount REAL NOT NULL,
      time TEXT,
      payment_mode TEXT DEFAULT 'Credit (7 Days)',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(lot_id) REFERENCES sales_lots(id) ON DELETE CASCADE,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 9. Accounts & Bahi-Khata Ledger
  await run(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      party_name TEXT NOT NULL,
      short_code TEXT,
      contact TEXT,
      address TEXT,
      total_purchases REAL DEFAULT 0,
      total_paid REAL DEFAULT 0,
      outstanding_udhaar REAL DEFAULT 0,
      credit_limit REAL DEFAULT 0,
      overdue_days INTEGER DEFAULT 0,
      monthly_interest_rate REAL DEFAULT 1.5,
      last_payment_date DATE,
      status TEXT DEFAULT 'Good',
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 10. Rokad Cashbook Transactions
  await run(`
    CREATE TABLE IF NOT EXISTS cash_transactions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      type TEXT NOT NULL, -- JAMA (Receipt), KHARCH (Payment)
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      time TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 11. General Journal Entries (रोजनामचा - Double Entry Dr = Cr)
  await run(`
    CREATE TABLE IF NOT EXISTS journal_entries (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      voucher_no TEXT NOT NULL,
      date DATE NOT NULL,
      debit_account TEXT NOT NULL,
      credit_account TEXT NOT NULL,
      amount REAL NOT NULL,
      narration TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 12. Pending Agency Access Requests
  await run(`
    CREATE TABLE IF NOT EXISTS pending_requests (
      id TEXT PRIMARY KEY,
      firm_name TEXT NOT NULL,
      proprietor TEXT NOT NULL,
      shop_no TEXT,
      mandi_name TEXT,
      apmc_license_no TEXT,
      phone TEXT NOT NULL,
      status TEXT DEFAULT 'Pending',
      requested_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // 13. Varieties / Grades Configuration
  await run(`
    CREATE TABLE IF NOT EXISTS varieties (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      commodity_id TEXT,
      commodity_name TEXT,
      name TEXT NOT NULL,
      name_hi TEXT,
      grade TEXT,
      default_rate REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 14. Mandi Expense Heads (Farmer & Buyer)
  await run(`
    CREATE TABLE IF NOT EXISTS expense_heads (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      hindi_name TEXT,
      target TEXT NOT NULL DEFAULT 'farmer', -- farmer, buyer, both
      type TEXT NOT NULL DEFAULT 'per_unit', -- per_unit, percentage, fixed
      default_amount REAL DEFAULT 0,
      is_mandatory INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 15. Audit Logs for Shift / User Activity Tracking
  await run(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      user_id TEXT,
      user_name TEXT NOT NULL,
      user_role TEXT,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      details TEXT,
      ip_address TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // 16. Crate & Driver Empty Crate Movement Ledger
  await run(`
    CREATE TABLE IF NOT EXISTS crate_transactions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      date DATE NOT NULL,
      entity_type TEXT NOT NULL,
      entity_name TEXT NOT NULL,
      entity_phone TEXT,
      party_type TEXT,
      vehicle_no TEXT,
      movement_type TEXT NOT NULL,
      crates_count INTEGER NOT NULL,
      reference_type TEXT,
      reference_id TEXT,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // 17. Demo / onboarding requests from the public landing page
  await run(`
    CREATE TABLE IF NOT EXISTS demo_leads (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      mandi_name TEXT,
      business_type TEXT,
      message TEXT,
      language TEXT,
      status TEXT DEFAULT 'New',
      ip_address TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Online plan payments (Razorpay): one row per checkout order
  await run(`
    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      user_id TEXT,
      plan TEXT NOT NULL,
      billing_cycle TEXT NOT NULL,
      base_amount REAL NOT NULL,
      tax_amount REAL NOT NULL,
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'INR',
      gateway TEXT DEFAULT 'razorpay',
      test_mode INTEGER DEFAULT 0,
      razorpay_order_id TEXT UNIQUE,
      razorpay_payment_id TEXT,
      status TEXT DEFAULT 'created',
      invoice_no TEXT,
      valid_until TEXT,
      error_reason TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      paid_at TIMESTAMP
    );
  `);

  // Kisan Patti: one saved settlement per lot, with the rates actually used,
  // so later rate changes never rewrite an old patti
  await run(`
    CREATE TABLE IF NOT EXISTS farmer_settlements (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      settlement_no TEXT NOT NULL,
      lot_id TEXT NOT NULL,
      date DATE NOT NULL,
      farmer_name TEXT NOT NULL,
      farmer_phone TEXT,
      commodity TEXT,
      variety TEXT,
      truck_no TEXT,
      unit TEXT,
      model TEXT DEFAULT 'commission',
      arrival_rate REAL DEFAULT 0,
      total_qty INTEGER DEFAULT 0,
      sold_qty INTEGER DEFAULT 0,
      unsold_qty INTEGER DEFAULT 0,
      sale_value REAL DEFAULT 0,
      gross REAL DEFAULT 0,
      commission_pct REAL DEFAULT 0,
      commission REAL DEFAULT 0,
      market_fee_pct REAL DEFAULT 0,
      market_fee REAL DEFAULT 0,
      unloading_rate REAL DEFAULT 0,
      unloading REAL DEFAULT 0,
      freight REAL DEFAULT 0,
      other_deductions TEXT,
      other_total REAL DEFAULT 0,
      total_deductions REAL DEFAULT 0,
      net_payable REAL DEFAULT 0,
      amount_paid REAL DEFAULT 0,
      status TEXT DEFAULT 'Pending', -- Pending, Partial, Paid, Cancelled
      lot_closed INTEGER DEFAULT 0,
      notes TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      cancelled_at DATETIME,
      cancelled_by TEXT,
      cancel_reason TEXT,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);

  // Money paid to farmers: against a patti, or on account (advance / dadani) with no patti
  await run(`
    CREATE TABLE IF NOT EXISTS farmer_payments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      payment_no TEXT NOT NULL,
      settlement_id TEXT,
      farmer_name TEXT NOT NULL,
      date DATE NOT NULL,
      amount REAL NOT NULL,
      mode TEXT NOT NULL DEFAULT 'Cash', -- Cash, Bank, UPI, Cheque, Advance Adjust
      reference TEXT,
      narration TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_farmer_settlements_lot ON farmer_settlements(tenant_id, lot_id)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_farmer_settlements_farmer ON farmer_settlements(tenant_id, farmer_name)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_farmer_payments_farmer ON farmer_payments(tenant_id, farmer_name)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_farmer_payments_settlement ON farmer_payments(settlement_id)`);

  // Money received from buyers: one row per receipt, so a receipt can be cancelled later
  await run(`
    CREATE TABLE IF NOT EXISTS buyer_receipts (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      receipt_no TEXT NOT NULL,
      account_id TEXT NOT NULL,
      party_id TEXT,
      party_name TEXT NOT NULL,
      date DATE NOT NULL,
      amount REAL NOT NULL,
      mode TEXT,
      money_mode TEXT DEFAULT 'cash', -- cash, bank
      reference TEXT,
      narration TEXT,
      status TEXT DEFAULT 'Active', -- Active, Cancelled
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      cancelled_at DATETIME,
      cancelled_by TEXT,
      cancel_reason TEXT,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_buyer_receipts_account ON buyer_receipts(tenant_id, account_id)`);

  // Freight paid to drivers: one row per payment, with how much went to which trip
  // (allocations: JSON [{ arrivalId, paid, balanceCut }]), so a payment can be cancelled later
  await run(`
    CREATE TABLE IF NOT EXISTS driver_payments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      voucher_no TEXT NOT NULL,
      date DATE NOT NULL,
      driver_name TEXT NOT NULL,
      truck_no TEXT,
      amount REAL NOT NULL,
      mode TEXT,
      money_mode TEXT DEFAULT 'cash', -- cash, bank
      narration TEXT,
      allocations TEXT,
      status TEXT DEFAULT 'Active', -- Active, Cancelled
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      cancelled_at DATETIME,
      cancelled_by TEXT,
      cancel_reason TEXT,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_driver_payments_truck ON driver_payments(tenant_id, truck_no)`);

  // Safe migrations for table extensions
  const safeAlter = async (table, columnDef) => {
    try {
      if (isPostgres) {
        const cleanDef = columnDef.replace(/"Dr"/g, "'Dr'");
        await run(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${cleanDef}`);
      } else {
        await run(`ALTER TABLE ${table} ADD COLUMN ${columnDef}`);
      }
    } catch (e) {
      // Column already exists, ignore
    }
  };

  await safeAlter('tenants', 'logo_url TEXT');
  await safeAlter('tenants', 'opening_cash REAL DEFAULT 0');
  await safeAlter('tenants', "business_type TEXT DEFAULT 'fruit_vegetable'");
  await safeAlter('tenants', 'workspace_config TEXT');
  await safeAlter('tenants', 'onboarding_completed INTEGER DEFAULT 1');
  // Super admin's per-agency switch for the extras (crates, chambers...): JSON { showCrates: 'on' | 'off' }
  await safeAlter('tenants', 'feature_overrides TEXT');
  // Statutory rates & charges (see utils/rates.js for how they are used)
  await safeAlter('tenants', 'buyer_dami_pct REAL DEFAULT 2');
  await safeAlter('tenants', 'market_fee_pct REAL DEFAULT 1');
  await safeAlter('tenants', 'rdf_pct REAL DEFAULT 1');
  await safeAlter('tenants', 'loading_palledari_per_unit REAL DEFAULT 2');
  await safeAlter('tenants', 'interest_rate_annual REAL DEFAULT 18');
  await safeAlter('tenants', 'credit_days INTEGER DEFAULT 15');
  // Dami % actually charged on each sale (so later rate changes do not rewrite old bills)
  await safeAlter('split_sales', 'dami_pct REAL');
  // Buyer bill breakdown posted to the buyer's account (NULL on sales saved before this was added)
  await safeAlter('split_sales', 'dami_amount REAL');
  await safeAlter('split_sales', 'loading_amount REAL');
  await safeAlter('split_sales', 'bill_amount REAL');
  await safeAlter('parties', 'bank_name TEXT');
  await safeAlter('parties', 'account_no TEXT');
  await safeAlter('parties', 'ifsc TEXT');
  await safeAlter('parties', 'upi_id TEXT');
  await safeAlter('parties', 'account_holder TEXT');
  await safeAlter('parties', 'pan TEXT');
  await safeAlter('parties', 'gstin TEXT');
  await safeAlter('parties', 'state TEXT');
  await safeAlter('parties', 'city TEXT');
  await safeAlter('parties', 'pincode TEXT');
  await safeAlter('parties', 'father_name TEXT');
  await safeAlter('parties', 'alternate_mobile TEXT');
  await safeAlter('parties', 'payment_terms_days INTEGER DEFAULT 15');
  await safeAlter('parties', 'opening_balance REAL DEFAULT 0');
  await safeAlter('parties', "balance_type TEXT DEFAULT 'Dr'");
  await safeAlter('parties', 'crates_balance INTEGER DEFAULT 0');
  await safeAlter('arrivals', 'arrival_rate REAL DEFAULT 0');
  await safeAlter('arrivals', 'total_arrival_amount REAL DEFAULT 0');
  await safeAlter('arrivals', 'manual_lot_no TEXT');
  await safeAlter('arrivals', 'custom_expenses TEXT');
  await safeAlter('arrivals', 'agent_name TEXT');
  await safeAlter('arrivals', 'agent_phone TEXT');
  await safeAlter('arrivals', "inward_type TEXT DEFAULT 'direct'");
  await safeAlter('arrivals', 'storage_location TEXT');
  await safeAlter('arrivals', 'driver_crates_in INTEGER DEFAULT 0');
  await safeAlter('arrivals', 'driver_crates_out INTEGER DEFAULT 0');
  await safeAlter('arrivals', 'driver_crates_balance INTEGER DEFAULT 0');
  await safeAlter('arrivals', 'farmer_crates_in INTEGER DEFAULT 0');
  await safeAlter('arrivals', 'farmer_crates_returned INTEGER DEFAULT 0');
  await safeAlter('arrivals', 'farmer_crates_balance INTEGER DEFAULT 0');
  await safeAlter('arrivals', "freight_payment_mode TEXT DEFAULT 'cash'");
  await safeAlter('sales_lots', 'arrival_rate REAL DEFAULT 0');
  await safeAlter('sales_lots', 'custom_expenses TEXT');
  await safeAlter('sales_lots', 'agent_name TEXT');
  await safeAlter('sales_lots', "inward_type TEXT DEFAULT 'direct'");
  await safeAlter('sales_lots', 'storage_location TEXT');
  await safeAlter('sales_lots', 'crates_balance INTEGER DEFAULT 0');
  await safeAlter('split_sales', 'arrival_rate REAL DEFAULT 0');
  await safeAlter('split_sales', 'custom_expenses TEXT');
  await safeAlter('split_sales', 'date DATE');
  await safeAlter('split_sales', 'buyer_crates_issued INTEGER DEFAULT 0');
  await safeAlter('split_sales', 'buyer_crates_returned INTEGER DEFAULT 0');
  await safeAlter('split_sales', 'storage_location TEXT');
  await safeAlter('subscriptions', "billing_cycle TEXT DEFAULT 'monthly'");
  await safeAlter('subscriptions', 'amount_paid REAL DEFAULT 0');
  await safeAlter('subscriptions', "payment_method TEXT DEFAULT 'UPI'");

  // ---- Phase 2: dated cash & bank book, cancellation with reversal, party links ----
  await safeAlter('tenants', 'opening_bank REAL DEFAULT 0');
  // Every money movement: business date, cash or bank, and what it belongs to
  await safeAlter('cash_transactions', 'date DATE');
  await safeAlter('cash_transactions', "mode TEXT DEFAULT 'cash'");
  await safeAlter('cash_transactions', 'ref_type TEXT');
  await safeAlter('cash_transactions', 'ref_id TEXT');
  await safeAlter('cash_transactions', 'party_id TEXT');
  await safeAlter('cash_transactions', 'account_head TEXT');
  await safeAlter('cash_transactions', 'voucher_no TEXT');
  await safeAlter('cash_transactions', 'reversal_of TEXT');
  await safeAlter('cash_transactions', 'reversed_by TEXT');
  await safeAlter('cash_transactions', 'created_by TEXT');
  // Journal lines: reversed vouchers stay visible; money_synced = its cash/bank side is already in the money book
  await safeAlter('journal_entries', "status TEXT DEFAULT 'Active'");
  await safeAlter('journal_entries', 'reversal_of TEXT');
  await safeAlter('journal_entries', 'money_synced INTEGER DEFAULT 0');
  // Cancelled sales stay on record (never deleted)
  await safeAlter('split_sales', "status TEXT DEFAULT 'Active'");
  await safeAlter('split_sales', 'voucher_no TEXT');
  await safeAlter('split_sales', 'party_id TEXT');
  await safeAlter('split_sales', 'cancelled_at DATETIME');
  await safeAlter('split_sales', 'cancelled_by TEXT');
  await safeAlter('split_sales', 'cancel_reason TEXT');
  await safeAlter('arrivals', 'farmer_party_id TEXT');
  await safeAlter('arrivals', 'driver_paid REAL DEFAULT 0');
  await safeAlter('arrivals', 'cancelled_at DATETIME');
  await safeAlter('arrivals', 'cancelled_by TEXT');
  await safeAlter('arrivals', 'cancel_reason TEXT');
  await safeAlter('sales_lots', 'farmer_party_id TEXT');
  await safeAlter('accounts', 'party_id TEXT');
  // Farmer payment reversals are stored as negative rows pointing at the original
  await safeAlter('farmer_payments', 'reversal_of TEXT');
  await safeAlter('farmer_payments', 'reversed INTEGER DEFAULT 0');
  await migratePhase2Data();

  // ---- Phase 3: weight trade, wastage, market fee payer, statements, paged lists ----
  // Who pays the APMC market fee: 'farmer' (deducted on the Kisan Patti) or 'buyer' (added to the buyer bill)
  await safeAlter('tenants', "market_fee_payer TEXT DEFAULT 'farmer'");
  // A sale can be priced per unit (bag/crate) or by net weight: rate_basis 'unit' | 'kg' | 'quintal'.
  // gross_amount always holds the sale value, whatever the basis.
  await safeAlter('split_sales', "rate_basis TEXT DEFAULT 'unit'");
  await safeAlter('split_sales', 'gross_weight REAL');
  await safeAlter('split_sales', 'tare_weight REAL');
  await safeAlter('split_sales', 'net_weight REAL');
  // Market fee charged to the buyer on this sale (0 when the farmer pays it)
  await safeAlter('split_sales', 'market_fee_amount REAL DEFAULT 0');
  // Units written off a lot as wastage / shortage (kharab maal)
  await safeAlter('sales_lots', 'wastage_qty INTEGER DEFAULT 0');
  await safeAlter('farmer_settlements', 'wastage_qty INTEGER DEFAULT 0');
  // The farmer's party on pattis and payments (see migrateFarmerPartyLinks)
  await safeAlter('farmer_settlements', 'farmer_party_id TEXT');
  await safeAlter('farmer_payments', 'farmer_party_id TEXT');
  await run(`
    CREATE TABLE IF NOT EXISTS lot_adjustments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      lot_id TEXT NOT NULL,
      date DATE NOT NULL,
      quantity INTEGER NOT NULL,
      type TEXT DEFAULT 'wastage', -- wastage, shortage, returned
      reason TEXT,
      status TEXT DEFAULT 'Active', -- Active, Cancelled
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      cancelled_at DATETIME,
      cancelled_by TEXT,
      cancel_reason TEXT,
      FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);
  for (const sql of [
    `CREATE INDEX IF NOT EXISTS idx_lot_adjustments_lot ON lot_adjustments(tenant_id, lot_id)`,
    `CREATE INDEX IF NOT EXISTS idx_arrivals_tenant_date ON arrivals(tenant_id, date)`,
    `CREATE INDEX IF NOT EXISTS idx_split_sales_tenant_date ON split_sales(tenant_id, date)`,
    `CREATE INDEX IF NOT EXISTS idx_sales_lots_tenant_status ON sales_lots(tenant_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_buyer_receipts_party ON buyer_receipts(tenant_id, party_id)`
  ]) {
    try { await run(sql); } catch (e) { console.error('Index warning:', e.message); }
  }

  // ---- PIN / password reset ----
  // must_change_pin = 1 after an admin sets a temporary PIN: the user picks a new one at next login
  await safeAlter('users', 'must_change_pin INTEGER DEFAULT 0');
  // "Forgot PIN" requests from the login screen, answered by the agency owner or the super admin
  await run(`
    CREATE TABLE IF NOT EXISTS password_reset_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      tenant_id TEXT,
      note TEXT,
      status TEXT DEFAULT 'Pending', -- Pending, Done, Dismissed
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME,
      resolved_by TEXT
    );
  `);
  try {
    await run(`CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_requests(user_id, status)`);
  } catch (e) { console.error('Index warning:', e.message); }

  // ---- Phase 4: plans ----
  // Plan limits count gaadi entries per month
  try {
    await run(`CREATE INDEX IF NOT EXISTS idx_arrivals_tenant_created ON arrivals(tenant_id, created_at)`);
  } catch (e) { console.error('Index warning:', e.message); }

  // ---- Super admin console: website enquiries ----
  // Email given on the website form (optional), so the super admin can reply by email
  await safeAlter('demo_leads', 'email TEXT');
  await safeAlter('demo_leads', 'updated_at TEXT');
  // Every email reply and internal note on an enquiry, oldest first
  await run(`
    CREATE TABLE IF NOT EXISTS lead_replies (
      id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL,
      channel TEXT NOT NULL,      -- email, note
      to_address TEXT,
      subject TEXT,
      body TEXT NOT NULL,
      status TEXT NOT NULL,       -- sent, failed, saved
      error TEXT,
      provider_id TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  try {
    await run(`CREATE INDEX IF NOT EXISTS idx_lead_replies_lead ON lead_replies(lead_id, created_at)`);
  } catch (e) { console.error('Index warning:', e.message); }

  // ---- Super admin console: website settings (text, contact, sections, SEO, prices) ----
  // One row per setting; value is JSON. No row = the built-in default.
  await run(`
    CREATE TABLE IF NOT EXISTS site_settings (
      setting_key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT,
      updated_by TEXT
    );
  `);

  // ---- Super admin console: blog (public at /blog) ----
  // body is simple Markdown (## headings, **bold**, lists, links); times are ISO text
  await run(`
    CREATE TABLE IF NOT EXISTS blog_posts (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      excerpt TEXT,
      body TEXT NOT NULL,
      cover_image TEXT,
      language TEXT DEFAULT 'en',
      status TEXT DEFAULT 'draft',  -- draft, published
      seo_title TEXT,
      seo_description TEXT,
      author_name TEXT,
      published_at TEXT,
      created_at TEXT,
      updated_at TEXT
    );
  `);
  try {
    await run(`CREATE INDEX IF NOT EXISTS idx_blog_posts_status ON blog_posts(status, published_at)`);
  } catch (e) { console.error('Index warning:', e.message); }

  // ---- Super admin console: plan expiry follow-ups (calls / WhatsApp reminders noted) ----
  await run(`
    CREATE TABLE IF NOT EXISTS tenant_followups (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      note TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT
    );
  `);
  try {
    await run(`CREATE INDEX IF NOT EXISTS idx_tenant_followups_tenant ON tenant_followups(tenant_id, created_at)`);
  } catch (e) { console.error('Index warning:', e.message); }

  // ---- Super admin console: keys for Razorpay / email, saved encrypted (see server/utils/secrets.js) ----
  await run(`
    CREATE TABLE IF NOT EXISTS app_secrets (
      secret_key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT,
      updated_by TEXT
    );
  `);

  // ---- Super admin console: server and browser errors (see server/utils/errorLog.js) ----
  await run(`
    CREATE TABLE IF NOT EXISTS error_logs (
      id TEXT PRIMARY KEY,
      source TEXT,
      status INTEGER,
      message TEXT,
      detail TEXT,
      path TEXT,
      created_at TEXT
    );
  `);
  try {
    await run(`CREATE INDEX IF NOT EXISTS idx_error_logs_created ON error_logs(created_at)`);
  } catch (e) { console.error('Index warning:', e.message); }

  // Plan payments: the invoice as issued (seller, buyer, tax split), kept so later setting changes never rewrite it
  await safeAlter('payments', 'invoice_data TEXT');

      await seedInitialData();
      // Break-glass: SUPER_ADMIN_RESET_PASSWORD=true sets the super admin's password from SUPER_ADMIN_PASSWORD
      await resetSuperAdminFromEnv();
      // One-time move of every agency onto the current plans, before plan limits apply
      await migrateLegacyPlans();
      // One-time starter blog posts when the blog is empty
      await seedStarterBlogPosts();
      // One-time: owner names without the firm in brackets
      await migrateOwnerNames();
      // Pattis and farmer payments linked to the farmer's party
      await migrateFarmerPartyLinks();
      // One-time: agencies made before the extras needed a paid plan keep the ones they use
      await migrateExtrasAccess();
      // Upgrade any pre-existing plaintext credentials in DB to bcrypt hashes
      await migratePlaintextPasswords();
      await run(`CREATE TABLE IF NOT EXISTS app_migrations (id TEXT PRIMARY KEY, applied_at TEXT)`);
      await recordSchemaFingerprint();
      schemaInitialized = true;
    } finally {
      schemaInitPromise = null;
    }
  });
  return schemaInitPromise;
}

function isBcryptHash(val) {
  return typeof val === 'string' && /^\$2[aby]\$\d{2}\$/.test(val);
}

// Automatically migrate any existing plaintext passwords/PINs to bcrypt hashes
async function migratePlaintextPasswords() {
  try {
    const rows = await query(`SELECT id, pin, password FROM users`);
    for (const u of rows || []) {
      const secret = u.password || u.pin;
      const pinNeedsHash = u.pin && !isBcryptHash(u.pin);
      const passNeedsHash = u.password && !isBcryptHash(u.password);
      if (pinNeedsHash || passNeedsHash) {
        const hashedPin = pinNeedsHash ? await bcrypt.hash(String(u.pin).trim(), 10) : u.pin;
        const hashedPass = passNeedsHash
          ? (u.password === u.pin && pinNeedsHash ? hashedPin : await bcrypt.hash(String(u.password).trim(), 10))
          : (u.password || hashedPin);
        await run(`UPDATE users SET pin = ?, password = ? WHERE id = ?`, [hashedPin, hashedPass || hashedPin, u.id]);
      } else if (!u.password && secret && isBcryptHash(secret)) {
        await run(`UPDATE users SET password = ? WHERE id = ?`, [secret, u.id]);
      }
    }
  } catch (err) {
    console.error('Password migration check warning:', err.message);
  }
}

// Phase 2 data upgrade. Safe to run on every start: each step only touches rows not done yet.
async function migratePhase2Data() {
  const { BANK_ACCOUNT, CASH_ACCOUNT } = require('../utils/accounts');
  const { toDateStr } = require('../utils/dates');
  const istDate = (col) => (isPostgres
    ? `CAST((${col} AT TIME ZONE 'Asia/Kolkata') AS DATE)`
    : `DATE(${col}, '+330 minutes')`);
  const istToday = isPostgres ? `CAST((NOW() AT TIME ZONE 'Asia/Kolkata') AS DATE)` : `DATE('now', '+330 minutes')`;

  const indexes = [
    `CREATE INDEX IF NOT EXISTS idx_cash_tx_book ON cash_transactions(tenant_id, mode, date)`,
    `CREATE INDEX IF NOT EXISTS idx_cash_tx_ref ON cash_transactions(tenant_id, ref_type, ref_id)`,
    `CREATE INDEX IF NOT EXISTS idx_journal_voucher ON journal_entries(tenant_id, voucher_no)`,
    `CREATE INDEX IF NOT EXISTS idx_split_sales_tenant_lot ON split_sales(tenant_id, lot_id)`,
    `CREATE INDEX IF NOT EXISTS idx_crate_tx_tenant ON crate_transactions(tenant_id, entity_type)`,
    `CREATE INDEX IF NOT EXISTS idx_farmer_payments_no ON farmer_payments(tenant_id, payment_no)`
  ];
  for (const sql of indexes) {
    try { await run(sql); } catch (e) { console.error('Index warning:', e.message); }
  }

  try {
    // Older cash entries had only a timestamp: their business date is the IST day they were made
    await run(`UPDATE cash_transactions SET date = COALESCE(${istDate('created_at')}, ${istToday}) WHERE date IS NULL`);
    await run(`UPDATE cash_transactions SET mode = 'cash' WHERE mode IS NULL OR mode = ''`);
  } catch (e) {
    console.error('Cash book date backfill warning:', e.message);
  }

  await run(`CREATE TABLE IF NOT EXISTS app_migrations (id TEXT PRIMARY KEY, applied_at TEXT)`);
  const done = await queryOne(`SELECT id FROM app_migrations WHERE id = 'phase2_books'`);
  if (done) return;

  try {
    await withTransaction(async () => {
      // 1. Bank side of older vouchers (driver/farmer bank payments, manual bank JVs) had no bank book row
      const bankLines = await query(`
        SELECT id, tenant_id, voucher_no, date, debit_account, credit_account, amount, narration, created_by
        FROM journal_entries
        WHERE COALESCE(money_synced, 0) = 0 AND (debit_account = ? OR credit_account = ?)
      `, [BANK_ACCOUNT, BANK_ACCOUNT]);
      for (const jv of bankLines) {
        const isIn = jv.debit_account === BANK_ACCOUNT;
        const other = isIn ? jv.credit_account : jv.debit_account;
        const jvDate = toDateStr(jv.date);
        await run(`
          INSERT INTO cash_transactions (id, tenant_id, type, title, amount, time, date, mode, ref_type, ref_id, voucher_no, created_by)
          VALUES (?, ?, ?, ?, ?, '', ?, 'bank', 'jv_line', ?, ?, ?)
        `, [`TX-MIG-${jv.id}`, jv.tenant_id, isIn ? 'JAMA' : 'KHARCH', String(jv.narration || other || jv.voucher_no).slice(0, 250),
          parseFloat(jv.amount) || 0, jvDate || null, jv.id, jv.voucher_no, jv.created_by || null]);
        // A bank-to-cash voucher also moved cash, which the older code already put in the cash book
        await run(`UPDATE journal_entries SET money_synced = 1 WHERE id = ?`, [jv.id]);
      }
      await run(`UPDATE journal_entries SET money_synced = 1 WHERE COALESCE(money_synced, 0) = 0 AND (debit_account = ? OR credit_account = ?)`, [CASH_ACCOUNT, CASH_ACCOUNT]);

      // 2. Link buyer accounts and sales to the party master (exact name; buyers first)
      await run(`
        UPDATE accounts SET party_id = (
          SELECT p.id FROM parties p
          WHERE p.tenant_id = accounts.tenant_id AND LOWER(TRIM(p.name)) = LOWER(TRIM(accounts.party_name))
          ORDER BY CASE WHEN p.type = 'Buyer' THEN 0 ELSE 1 END, p.created_at ASC LIMIT 1
        ) WHERE party_id IS NULL
      `);
      await run(`
        UPDATE split_sales SET party_id = (
          SELECT p.id FROM parties p
          WHERE p.tenant_id = split_sales.tenant_id AND LOWER(TRIM(p.name)) = LOWER(TRIM(split_sales.buyer_name))
          ORDER BY CASE WHEN p.type = 'Buyer' THEN 0 ELSE 1 END, p.created_at ASC LIMIT 1
        ) WHERE party_id IS NULL
      `);
      await run(`
        UPDATE arrivals SET farmer_party_id = (
          SELECT p.id FROM parties p
          WHERE p.tenant_id = arrivals.tenant_id AND LOWER(TRIM(p.name)) = LOWER(TRIM(arrivals.farmer_name))
          ORDER BY CASE WHEN p.type = 'Farmer' THEN 0 ELSE 1 END, p.created_at ASC LIMIT 1
        ) WHERE farmer_party_id IS NULL
      `);
      await run(`
        UPDATE sales_lots SET farmer_party_id = (
          SELECT p.id FROM parties p
          WHERE p.tenant_id = sales_lots.tenant_id AND LOWER(TRIM(p.name)) = LOWER(TRIM(sales_lots.farmer_name))
          ORDER BY CASE WHEN p.type = 'Farmer' THEN 0 ELSE 1 END, p.created_at ASC LIMIT 1
        ) WHERE farmer_party_id IS NULL
      `);
      await run(`INSERT INTO app_migrations (id, applied_at) VALUES ('phase2_books', ?)`, [new Date().toISOString()]);
    });
  } catch (e) {
    console.error('Phase 2 data migration warning:', e.message);
  }
}

// One-time: sign-up used to save the owner as "Owner (Firm)". Keep just the owner's name, only
// where the name is still exactly that (a name the owner changed later is left alone).
async function migrateOwnerNames() {
  await run(`CREATE TABLE IF NOT EXISTS app_migrations (id TEXT PRIMARY KEY, applied_at TEXT)`);
  const done = await queryOne(`SELECT id FROM app_migrations WHERE id = ?`, ['owner_names_v1']);
  if (done) return;
  try {
    await run(`
      UPDATE users SET name = (SELECT TRIM(t.proprietor) FROM tenants t WHERE t.id = users.tenant_id)
      WHERE role = 'shop_admin' AND EXISTS (
        SELECT 1 FROM tenants t
        WHERE t.id = users.tenant_id AND TRIM(COALESCE(t.proprietor, '')) <> ''
          AND users.name = TRIM(t.proprietor) || ' (' || TRIM(t.firm_name) || ')'
      )
    `);
    await run(`INSERT INTO app_migrations (id, applied_at) VALUES (?, ?)`, ['owner_names_v1', new Date().toISOString()]);
  } catch (e) {
    // Another server instance did it at the same moment
    console.error('Owner names migration warning:', e.message);
  }
}

// One-time: the extras (crates, chambers, driver freight, agent) now come with the Pro plan.
// Agencies that existed before keep every extra their screens showed, as a super-admin 'on'
// (the super admin can change it per agency). Agencies made later start with none of these set.
async function migrateExtrasAccess() {
  await run(`CREATE TABLE IF NOT EXISTS app_migrations (id TEXT PRIMARY KEY, applied_at TEXT)`);
  const done = await queryOne(`SELECT id FROM app_migrations WHERE id = ?`, ['extras_access_v1']);
  if (done) return;
  // Switches of the old business types (same as routes/auth.js presets); fruit_vegetable when unknown
  const PRESETS = {
    banana_store: { showCrates: true, showChambers: true, showDriverFreight: true, showAgent: true },
    cold_storage: { showCrates: true, showChambers: true, showDriverFreight: true, showAgent: false },
    grain_mandi: { showCrates: false, showChambers: false, showDriverFreight: true, showAgent: true },
    fruit_vegetable: { showCrates: true, showChambers: false, showDriverFreight: true, showAgent: true },
    general_wholesale: { showCrates: false, showChambers: false, showDriverFreight: false, showAgent: false }
  };
  try {
    const rows = await query(`SELECT id, business_type, workspace_config FROM tenants WHERE feature_overrides IS NULL OR feature_overrides = ''`);
    for (const row of rows) {
      const type = row.business_type === 'general' ? 'general_wholesale' : row.business_type;
      let config = { ...(PRESETS[type] || PRESETS.fruit_vegetable) };
      try {
        const saved = row.workspace_config ? JSON.parse(row.workspace_config) : null;
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) config = { ...PRESETS.fruit_vegetable, ...saved };
      } catch { /* keep the preset */ }
      const overrides = {};
      for (const key of ['showCrates', 'showChambers', 'showDriverFreight', 'showAgent']) {
        if (config[key] !== false) overrides[key] = 'on';
      }
      await run(`UPDATE tenants SET feature_overrides = ? WHERE id = ?`, [JSON.stringify(overrides), row.id]);
    }
    await run(`INSERT INTO app_migrations (id, applied_at) VALUES (?, ?)`, ['extras_access_v1', new Date().toISOString()]);
  } catch (e) {
    // Another server instance did it at the same moment
    console.error('Extras access migration warning:', e.message);
  }
}

// Pattis and farmer payments carry the farmer's party id (from the lot, and from the patti for its
// payments), so two farmers with the same name keep separate accounts. Fills rows saved before the
// column existed; safe to run again (only empty ids are filled).
async function migrateFarmerPartyLinks() {
  try {
    await run(`
      UPDATE farmer_settlements SET farmer_party_id = (
        SELECT l.farmer_party_id FROM sales_lots l WHERE l.id = farmer_settlements.lot_id AND l.tenant_id = farmer_settlements.tenant_id
      ) WHERE farmer_party_id IS NULL
    `);
    await run(`
      UPDATE farmer_payments SET farmer_party_id = (
        SELECT s.farmer_party_id FROM farmer_settlements s WHERE s.id = farmer_payments.settlement_id AND s.tenant_id = farmer_payments.tenant_id
      ) WHERE farmer_party_id IS NULL AND settlement_id IS NOT NULL
    `);
    // A cancellation row belongs to the same farmer as the payment it cancels
    await run(`
      UPDATE farmer_payments SET farmer_party_id = (
        SELECT o.farmer_party_id FROM farmer_payments o WHERE o.id = farmer_payments.reversal_of
      ) WHERE farmer_party_id IS NULL AND reversal_of IS NOT NULL
    `);
  } catch (e) {
    console.error('Farmer party links migration warning:', e.message);
  }
}

// One-time: publish the starter blog posts (mandi topics, English + Hindi) when the blog has no
// posts at all. Recorded in app_migrations, so posts the super admin deletes later never come back.
async function seedStarterBlogPosts() {
  await run(`CREATE TABLE IF NOT EXISTS app_migrations (id TEXT PRIMARY KEY, applied_at TEXT)`);
  const done = await queryOne(`SELECT id FROM app_migrations WHERE id = ?`, ['blog_starter_v1']);
  if (done) return;

  try {
    const row = await queryOne(`SELECT COUNT(*) AS n FROM blog_posts`);
    if (!(Number(row?.n) > 0)) {
      const { STARTER_POSTS, STARTER_AUTHOR } = require('./blogStarterPosts');
      const start = Date.now();
      // English and Hindi of one topic share a time; topics a minute apart keep a fixed order
      const pairs = STARTER_POSTS.length / 2;
      for (let i = 0; i < STARTER_POSTS.length; i++) {
        const p = STARTER_POSTS[i];
        const at = new Date(start - (pairs - Math.floor(i / 2)) * 60000).toISOString();
        await run(
          `INSERT INTO blog_posts (id, slug, title, excerpt, body, cover_image, language, status, seo_title, seo_description, author_name, published_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, NULL, ?, 'published', ?, ?, ?, ?, ?, ?)`,
          [`starter-${p.slug}`, p.slug, p.title, p.excerpt, p.body, p.language, p.title, p.seo_description, STARTER_AUTHOR, at, at, at]
        );
      }
    }
    await run(`INSERT INTO app_migrations (id, applied_at) VALUES (?, ?)`, ['blog_starter_v1', new Date().toISOString()]);
  } catch (e) {
    // Another server instance seeded at the same moment (same ids), or the blog table is missing
    console.error('Starter blog posts warning:', e.message);
  }
}

// Days every paid agency gets from the day plan limits go live
const PLAN_MIGRATION_DAYS = 30;

// One-time move to the current plans (runs once, recorded in app_migrations).
// Before this, no plan or end date was ever checked, so many agencies have an old plan name
// (Monthly / Yearly, now Pro) or an end date that passed unnoticed. Each paid agency gets at
// least PLAN_MIGRATION_DAYS from today, so nobody loses features on the day limits start.
async function migrateLegacyPlans() {
  await run(`CREATE TABLE IF NOT EXISTS app_migrations (id TEXT PRIMARY KEY, applied_at TEXT)`);
  const done = await queryOne(`SELECT id FROM app_migrations WHERE id = ?`, ['plans_v2']);
  if (done) return;

  const { normalizePlan, LEGACY_PLANS, PLAN_PRICES } = require('../utils/plans');
  const { todayIST, toDateStr } = require('../utils/dates');
  const floor = new Date(`${todayIST()}T00:00:00Z`);
  floor.setUTCDate(floor.getUTCDate() + PLAN_MIGRATION_DAYS);
  const minValid = floor.toISOString().slice(0, 10);

  const rows = await query(
    `SELECT t.id AS tenant_id, s.id AS sub_id, s.plan, s.valid_until, s.billing_cycle
     FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id = t.id`
  );
  let changed = 0;
  for (const r of rows) {
    if (!r.sub_id) {
      await run(
        `INSERT INTO subscriptions (id, tenant_id, plan, status, valid_until, price, billing_cycle, amount_paid, payment_method)
         VALUES (?, ?, 'Pro', 'Active', ?, ?, 'monthly', 0, 'MIGRATION')`,
        ['SUB-MIG-' + r.tenant_id, r.tenant_id, minValid, PLAN_PRICES.Pro.monthly]
      );
      changed++;
      continue;
    }
    const raw = String(r.plan || '').trim();
    const known = normalizePlan(raw);
    const plan = known || LEGACY_PLANS[raw.toLowerCase()] || 'Pro';
    if (plan === 'Free') {
      if (raw !== 'Free') { await run(`UPDATE subscriptions SET plan = 'Free' WHERE id = ?`, [r.sub_id]); changed++; }
      continue;
    }
    const oldCycle = String(r.billing_cycle || '').toLowerCase();
    const cycle = !known
      ? (raw.toLowerCase() === 'yearly' ? 'annual' : 'monthly')
      : (oldCycle === 'trial' ? 'trial' : oldCycle === 'annual' || oldCycle === 'yearly' ? 'annual' : 'monthly');
    const current = toDateStr(r.valid_until);
    const validUntil = !current || current < minValid ? minValid : current;
    if (!known || plan !== raw || cycle !== oldCycle || validUntil !== current) {
      const price = cycle === 'trial' ? 0 : PLAN_PRICES[plan][cycle];
      await run(
        `UPDATE subscriptions SET plan = ?, billing_cycle = ?, valid_until = ?, price = ? WHERE id = ?`,
        [plan, cycle, validUntil, price, r.sub_id]
      );
      changed++;
    }
  }
  try {
    await run(`INSERT INTO app_migrations (id, applied_at) VALUES (?, ?)`, ['plans_v2', new Date().toISOString()]);
  } catch (e) {
    // Another server instance recorded it at the same moment: the updates above are the same
  }
  if (changed) console.log(`✓ Plans: ${changed} agencies moved to the current plans (at least ${PLAN_MIGRATION_DAYS} days each).`);
}

// Super admin forgot the password: set SUPER_ADMIN_RESET_PASSWORD=true (with SUPER_ADMIN_EMAIL and
// SUPER_ADMIN_PASSWORD) in the server environment and restart / redeploy. The password is set from
// SUPER_ADMIN_PASSWORD on start; remove the flag afterwards so it is not reset on every start.
async function resetSuperAdminFromEnv() {
  const flag = String(process.env.SUPER_ADMIN_RESET_PASSWORD || '').trim().toLowerCase();
  if (!['1', 'true', 'yes'].includes(flag)) return;
  const superEmail = (process.env.SUPER_ADMIN_EMAIL || '').trim();
  const superPass = (process.env.SUPER_ADMIN_PASSWORD || '').trim();
  if (!superEmail || superPass.length < 8) {
    console.error('[Super Admin Reset] SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD (8+ characters) are required; nothing changed.');
    return;
  }
  try {
    const hashed = await bcrypt.hash(superPass, 10);
    const res = await run(
      `UPDATE users SET pin = ?, password = ?, must_change_pin = 0 WHERE role = 'super_admin' AND (LOWER(email) = LOWER(?) OR id = 'usr-superadmin')`,
      [hashed, hashed, superEmail]
    );
    console.warn(`[Super Admin Reset] Password set from SUPER_ADMIN_PASSWORD (${res.changes || 0} account). Remove SUPER_ADMIN_RESET_PASSWORD from the environment now.`);
  } catch (err) {
    console.error('[Super Admin Reset] failed:', err.message);
  }
}

// Seed Initial Platform Data
async function seedInitialData() {
  // Check if super admin exists (seed from environment variables, NEVER hardcoded credentials)
  const superEmail = (process.env.SUPER_ADMIN_EMAIL || '').trim();
  const superPass = (process.env.SUPER_ADMIN_PASSWORD || '').trim();
  if (superEmail && superPass) {
    const superAdmin = await queryOne(`SELECT id FROM users WHERE LOWER(email) = LOWER(?) OR id = 'usr-superadmin'`, [superEmail]);
    if (!superAdmin) {
      const hashedSuper = await bcrypt.hash(superPass, 10);
      await run(`
        INSERT INTO users (id, tenant_id, name, email, phone, pin, password, role, role_label, permissions)
        VALUES ('usr-superadmin', NULL, 'Devesh Chaturvedi', ?, '9999999999', ?, ?, 'super_admin', 'Platform Super Admin', 'Full Oversight');
      `, [superEmail, hashedSuper, hashedSuper]);
    }
  }

  // Check if tenant-sgfc exists
  const sgfc = await queryOne(`SELECT * FROM tenants WHERE id = 'tenant-sgfc'`);
  if (!sgfc) {
    // 1. Tenant SGFC
    await run(`
      INSERT INTO tenants (id, firm_name, hindi_name, tagline, proprietor, shop_no, mandi_name, apmc_license_no, gstin, phone, bank_name, account_no, ifsc, upi_id, standard_commission, palledari_rate_per_box, theme_color, status, owner_user_id)
      VALUES ('tenant-sgfc', 'Shree Ganesh Fruit Co.', 'श्री गणेश फ्रूट कंपनी', 'Specialist in Shimla & Kashmir Apples', 'Ganesh Shanker', 'Shop No. C-42, New Fruit Market', 'Azadpur Mandi, Delhi - 110033', 'DL-APMC-F-09142', '07AAECG1234F1Z5', '+91 98100 12345', 'Punjab National Bank, Azadpur', '0129002100045123', 'PUNB0012900', 'shreeganesh.fruit@pnb', 2.5, 12, 'emerald', 'Active', 'usr-sgfc-admin');
    `);

    // Subscription
    await run(`
      INSERT INTO subscriptions (id, tenant_id, plan, status, valid_until, price)
      VALUES ('sub-sgfc', 'tenant-sgfc', 'Monthly', 'Active', '2026-10-21', 1999);
    `);

    // Users (hashed with bcrypt)
    const sgfcAdminHash = await bcrypt.hash('1234', 10);
    const sgfcMunshiHash = await bcrypt.hash('1111', 10);
    const sgfcAccHash = await bcrypt.hash('2222', 10);
    await run(`
      INSERT INTO users (id, tenant_id, name, email, phone, pin, password, role, role_label, permissions)
      VALUES 
        ('usr-sgfc-admin', 'tenant-sgfc', 'Ganesh Shanker', 'ganesh@shreeganesh.com', '9810012345', ?, ?, 'shop_admin', 'Agency Owner / Partner', 'Full Control'),
        ('usr-sgfc-munshi', 'tenant-sgfc', 'Radhe Shyam', 'radhe@shreeganesh.com', '9816612345', ?, ?, 'munshi', 'Munshi (Data Entry)', 'Arrivals, Sales & Slips'),
        ('usr-sgfc-accountant', 'tenant-sgfc', 'Mohan Lal', 'mohan@shreeganesh.com', '9817712345', ?, ?, 'accountant', 'Accountant (Cashier)', 'Bahi-Khata & Rokad');
    `, [sgfcAdminHash, sgfcAdminHash, sgfcMunshiHash, sgfcMunshiHash, sgfcAccHash, sgfcAccHash]);

    // Commodities
    await run(`
      INSERT INTO commodities (id, tenant_id, name_en, name_hi, category, default_unit, unit_weight_kg, tare_deduction_kg, standard_commission_pct, palledari_rate_per_unit, active)
      VALUES 
        ('COMM-1', 'tenant-sgfc', 'Apple - Royal Delicious', 'सेब - रॉयल', 'Fruit', 'Box (20kg)', 20, 1.5, 2.5, 12, 1),
        ('COMM-2', 'tenant-sgfc', 'Apple - Golden Delicious', 'सेब - गोल्डन', 'Fruit', 'Box (20kg)', 20, 1.5, 2.5, 12, 1),
        ('COMM-3', 'tenant-sgfc', 'Pomegranate - Solapur Bhagwa', 'अनार - भगवा', 'Fruit', 'Crate (10kg)', 10, 0.8, 3.0, 8, 1);
    `);

    // Parties
    await run(`
      INSERT INTO parties (id, tenant_id, short_code, name, type, mobile, address, credit_limit, current_balance)
      VALUES 
        ('P-101', 'tenant-sgfc', 'AGW', 'Aggarwal Wholesale Mart', 'Buyer', '+91 98110 55432', 'Shop 14, Tilak Nagar Mandi', 200000, 125000),
        ('P-102', 'tenant-sgfc', 'RJD', 'Rajdhani Hotel Supplies', 'Buyer', '+91 99100 88776', 'B-21, Daryaganj, Delhi', 150000, 110000),
        ('P-201', 'tenant-sgfc', 'NEG', 'Harish Negi', 'Farmer', '+91 98160 44321', 'Kotkhai, Shimla (HP)', 0, 0);
    `);

    // Accounts
    await run(`
      INSERT INTO accounts (id, tenant_id, party_name, short_code, contact, address, total_purchases, total_paid, outstanding_udhaar, credit_limit, overdue_days, status)
      VALUES 
        ('ACC-1', 'tenant-sgfc', 'Aggarwal Wholesale Mart', 'AGW', '+91 98110 55432', 'Shop 14, Tilak Nagar', 485000, 360000, 125000, 200000, 14, 'Warning'),
        ('ACC-2', 'tenant-sgfc', 'Rajdhani Hotel Supplies', 'RJD', '+91 99100 88776', 'B-21, Daryaganj', 320000, 210000, 110000, 150000, 22, 'Critical');
    `);

    // Cashbook
    await run(`
      INSERT INTO cash_transactions (id, tenant_id, type, title, amount, time)
      VALUES 
        ('TX-1', 'tenant-sgfc', 'JAMA', 'Cash received from Aggarwal Mart', 45000, '06:10 AM'),
        ('TX-2', 'tenant-sgfc', 'KHARCH', 'Driver Freight Advance (HP-10-B-9812)', 15000, '04:30 AM');
    `);

    // Journals
    await run(`
      INSERT INTO journal_entries (id, tenant_id, voucher_no, date, debit_account, credit_account, amount, narration, created_by)
      VALUES 
        ('JV-1', 'tenant-sgfc', 'JV-2026-001', '2026-09-21', 'Cash in Hand (रोकड़)', 'Aggarwal Wholesale Mart (AGW)', 45000, 'Spot cash partial payment', 'Radhe Shyam (Munshi)');
    `);
  }

  // Check if tenant-rat exists
  const rat = await queryOne(`SELECT * FROM tenants WHERE id = 'tenant-rat'`);
  if (!rat) {
    // 2. Tenant Royal Apple Traders (Balwinder Singh)
    await run(`
      INSERT INTO tenants (id, firm_name, hindi_name, tagline, proprietor, shop_no, mandi_name, apmc_license_no, gstin, phone, bank_name, account_no, ifsc, upi_id, standard_commission, palledari_rate_per_box, theme_color, status, owner_user_id)
      VALUES ('tenant-rat', 'Royal Apple Traders', 'रॉयल एप्पल ट्रेडर्स', 'Premium Apple Commission Agents', 'Balwinder Singh', 'Shop No. B-12, Subzi Mandi', 'Azadpur Mandi, Delhi - 110033', 'DL-APMC-F-11029', '07BBECG9876F1Z2', '+91 98110 12345', 'State Bank of India, Azadpur', '0349002100088990', 'SBIN0001234', 'royalapple@sbi', 2.5, 12, 'maroon', 'Active', 'usr-rat-admin');
    `);

    // Subscription
    await run(`
      INSERT INTO subscriptions (id, tenant_id, plan, status, valid_until, price)
      VALUES ('sub-rat', 'tenant-rat', 'Yearly', 'Active', '2027-09-21', 19999);
    `);

    // User (hashed with bcrypt)
    const ratHash = await bcrypt.hash('1234', 10);
    await run(`
      INSERT INTO users (id, tenant_id, name, email, phone, pin, password, role, role_label, permissions)
      VALUES ('usr-rat-admin', 'tenant-rat', 'Balwinder Singh', 'balwinder@mandi.in', '9811012345', ?, ?, 'shop_admin', 'Agency Owner / Partner', 'Full Control');
    `, [ratHash, ratHash]);

    // Commodities
    await run(`
      INSERT INTO commodities (id, tenant_id, name_en, name_hi, category, default_unit, unit_weight_kg, tare_deduction_kg, standard_commission_pct, palledari_rate_per_unit, active)
      VALUES 
        ('COMM-RAT-1', 'tenant-rat', 'Apple - Kinnaur Special', 'सेब - किन्नौर', 'Fruit', 'Box (20kg)', 20, 1.5, 2.5, 12, 1),
        ('COMM-RAT-2', 'tenant-rat', 'Tomato - Hybrid Green', 'टमाटर - हाइब्रिड', 'Vegetable', 'Crate (25kg)', 25, 1.0, 2.0, 5, 1);
    `);

    // Parties
    await run(`
      INSERT INTO parties (id, tenant_id, short_code, name, type, mobile, address, credit_limit, current_balance)
      VALUES 
        ('P-RAT-1', 'tenant-rat', 'KSP', 'Kisan Seva Kendra', 'Farmer', '+91 98765 11223', 'Theog, Shimla (HP)', 0, 0),
        ('P-RAT-2', 'tenant-rat', 'DMC', 'Delhi Metro Fruits', 'Buyer', '+91 98101 22334', 'Okhla Mandi, Delhi', 300000, 45000);
    `);

    // Accounts
    await run(`
      INSERT INTO accounts (id, tenant_id, party_name, short_code, contact, address, total_purchases, total_paid, outstanding_udhaar, credit_limit, overdue_days, status)
      VALUES 
        ('ACC-RAT-1', 'tenant-rat', 'Delhi Metro Fruits', 'DMC', '+91 98101 22334', 'Okhla Mandi', 145000, 100000, 45000, 300000, 5, 'Good');
    `);
  }
}

async function auditLog({ tenantId, userId, userName, userRole, action, entityType, entityId, details, ipAddress }) {
  try {
    const id = 'AUD-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);
    await run(`
      INSERT INTO audit_logs (id, tenant_id, user_id, user_name, user_role, action, entity_type, entity_id, details, ip_address)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      id,
      tenantId || 'system',
      userId || null,
      userName || 'Munshi / Staff',
      userRole || 'staff',
      action,
      entityType || null,
      entityId || null,
      typeof details === 'object' ? JSON.stringify(details) : (details || ''),
      ipAddress || null
    ]);
  } catch (err) {
    console.error('Audit log write error:', err.message);
  }
}

module.exports = {
  db: sqliteDb,
  pgPool,
  isPostgres,
  initSqlite,
  query,
  queryOne,
  run,
  withTransaction,
  initSchema,
  auditLog
};
