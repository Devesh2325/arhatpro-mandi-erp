-- ==============================================================================
-- ArhatPro Mandi ERP - Supabase PostgreSQL Cloud Schema Migration
-- Run this in your Supabase Dashboard: SQL Editor -> New Query -> Run
-- ==============================================================================

-- 1. Enable UUID extension if needed
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. Tenants (Agencies / Mandi Firms)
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
  standard_commission NUMERIC DEFAULT 2.5,
  palledari_rate_per_box NUMERIC DEFAULT 12,
  stationery_charges NUMERIC DEFAULT 15,
  bill_format TEXT DEFAULT 'thermal',
  bill_disclaimer TEXT,
  logo_icon TEXT DEFAULT '🍎',
  logo_url TEXT,
  theme_color TEXT DEFAULT 'emerald',
  status TEXT DEFAULT 'Active',
  owner_user_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Subscriptions
CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan TEXT DEFAULT 'Monthly',
  status TEXT DEFAULT 'Active',
  valid_until DATE,
  price NUMERIC DEFAULT 1999,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Users & Staff
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT NOT NULL UNIQUE,
  pin TEXT NOT NULL,
  password TEXT,
  role TEXT NOT NULL,
  role_label TEXT,
  permissions TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Commodities (Produce Master)
CREATE TABLE IF NOT EXISTS commodities (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name_en TEXT NOT NULL,
  name_hi TEXT,
  category TEXT DEFAULT 'Fruit',
  default_unit TEXT DEFAULT 'Box (20kg)',
  unit_weight_kg NUMERIC DEFAULT 20,
  tare_deduction_kg NUMERIC DEFAULT 1.0,
  standard_commission_pct NUMERIC DEFAULT 2.5,
  palledari_rate_per_unit NUMERIC DEFAULT 10,
  active INTEGER DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Parties (Farmers / Growers & Buyers / Khareeddar)
CREATE TABLE IF NOT EXISTS parties (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  short_code TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL, -- 'Farmer' or 'Buyer'
  mobile TEXT NOT NULL,
  alternate_mobile TEXT,
  father_name TEXT,
  address TEXT,
  city TEXT,
  state TEXT,
  pincode TEXT,
  pan TEXT,
  gstin TEXT,
  bank_name TEXT,
  account_no TEXT,
  ifsc TEXT,
  upi_id TEXT,
  account_holder TEXT,
  payment_terms_days INTEGER DEFAULT 15,
  credit_limit NUMERIC DEFAULT 0,
  opening_balance NUMERIC DEFAULT 0,
  balance_type TEXT DEFAULT 'Dr',
  current_balance NUMERIC DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. Inward Arrivals (Truck Inward Register)
CREATE TABLE IF NOT EXISTS arrivals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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
  total_freight NUMERIC DEFAULT 0,
  freight_advance_paid NUMERIC DEFAULT 0,
  freight_balance NUMERIC DEFAULT 0,
  unloading_palledari NUMERIC DEFAULT 0,
  status TEXT DEFAULT 'Ready for Sale',
  transferred_to_lot INTEGER DEFAULT 0,
  lot_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. Sales Lots (Auction / Yard Inventory)
CREATE TABLE IF NOT EXISTS sales_lots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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
  reserve_price NUMERIC,
  current_bid NUMERIC,
  highest_bidder TEXT,
  bids_count INTEGER DEFAULT 0,
  status TEXT DEFAULT 'live',
  truck_no TEXT,
  freight_advance_paid NUMERIC DEFAULT 0,
  palledari_per_unit NUMERIC DEFAULT 12,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 9. Split Sales (Multi-Buyer Auction Sales)
CREATE TABLE IF NOT EXISTS split_sales (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL REFERENCES sales_lots(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sale_code TEXT,
  buyer_name TEXT NOT NULL,
  buyer_contact TEXT,
  quantity INTEGER NOT NULL,
  rate NUMERIC NOT NULL,
  gross_amount NUMERIC NOT NULL,
  time TEXT,
  payment_mode TEXT DEFAULT 'Credit (7 Days)',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 10. Accounts & Bahi-Khata Ledger
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  party_name TEXT NOT NULL,
  short_code TEXT,
  contact TEXT,
  address TEXT,
  total_purchases NUMERIC DEFAULT 0,
  total_paid NUMERIC DEFAULT 0,
  outstanding_udhaar NUMERIC DEFAULT 0,
  credit_limit NUMERIC DEFAULT 0,
  overdue_days INTEGER DEFAULT 0,
  monthly_interest_rate NUMERIC DEFAULT 1.5,
  last_payment_date DATE,
  status TEXT DEFAULT 'Good',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 11. Rokad Cashbook Transactions
CREATE TABLE IF NOT EXISTS cash_transactions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  type TEXT NOT NULL, -- 'JAMA' or 'KHARCH'
  title TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  time TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 12. General Journal Entries (रोजनामचा)
CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  voucher_no TEXT NOT NULL,
  date DATE NOT NULL,
  debit_account TEXT NOT NULL,
  credit_account TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  narration TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 13. Pending Agency Registrations
CREATE TABLE IF NOT EXISTS pending_requests (
  id TEXT PRIMARY KEY,
  firm_name TEXT NOT NULL,
  proprietor TEXT NOT NULL,
  shop_no TEXT,
  mandi_name TEXT,
  apmc_license_no TEXT,
  phone TEXT NOT NULL,
  status TEXT DEFAULT 'Pending',
  requested_at TIMESTAMPTZ DEFAULT NOW()
);

-- 14. Demo / onboarding requests from the public landing page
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
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Online plan payments (Razorpay): one row per checkout order
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT,
  plan TEXT NOT NULL,
  billing_cycle TEXT NOT NULL,
  base_amount NUMERIC NOT NULL,
  tax_amount NUMERIC NOT NULL,
  amount NUMERIC NOT NULL,
  currency TEXT DEFAULT 'INR',
  gateway TEXT DEFAULT 'razorpay',
  test_mode INTEGER DEFAULT 0,
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT,
  status TEXT DEFAULT 'created',
  invoice_no TEXT,
  valid_until TEXT,
  error_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_payments_tenant ON payments(tenant_id);

-- Create helpful indexes for ultra-fast queries
CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);
CREATE INDEX IF NOT EXISTS idx_parties_tenant ON parties(tenant_id);
CREATE INDEX IF NOT EXISTS idx_arrivals_tenant ON arrivals(tenant_id);
CREATE INDEX IF NOT EXISTS idx_sales_lots_tenant ON sales_lots(tenant_id);
CREATE INDEX IF NOT EXISTS idx_split_sales_lot ON split_sales(lot_id);
CREATE INDEX IF NOT EXISTS idx_accounts_tenant ON accounts(tenant_id);
CREATE INDEX IF NOT EXISTS idx_cash_tx_tenant ON cash_transactions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_journal_tenant ON journal_entries(tenant_id);

-- Statutory rates & charges per firm (see server/utils/rates.js)
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS buyer_dami_pct NUMERIC DEFAULT 2;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS market_fee_pct NUMERIC DEFAULT 1;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS rdf_pct NUMERIC DEFAULT 1;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS loading_palledari_per_unit NUMERIC DEFAULT 2;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS interest_rate_annual NUMERIC DEFAULT 18;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS credit_days INTEGER DEFAULT 15;
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS dami_pct NUMERIC;

-- Buyer bill breakdown posted to the buyer's account
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS dami_amount NUMERIC;
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS loading_amount NUMERIC;
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS bill_amount NUMERIC;

-- Kisan Patti (farmer settlement), one per lot, saved with the rates used
CREATE TABLE IF NOT EXISTS farmer_settlements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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
  arrival_rate NUMERIC DEFAULT 0,
  total_qty INTEGER DEFAULT 0,
  sold_qty INTEGER DEFAULT 0,
  unsold_qty INTEGER DEFAULT 0,
  sale_value NUMERIC DEFAULT 0,
  gross NUMERIC DEFAULT 0,
  commission_pct NUMERIC DEFAULT 0,
  commission NUMERIC DEFAULT 0,
  market_fee_pct NUMERIC DEFAULT 0,
  market_fee NUMERIC DEFAULT 0,
  unloading_rate NUMERIC DEFAULT 0,
  unloading NUMERIC DEFAULT 0,
  freight NUMERIC DEFAULT 0,
  other_deductions TEXT,
  other_total NUMERIC DEFAULT 0,
  total_deductions NUMERIC DEFAULT 0,
  net_payable NUMERIC DEFAULT 0,
  amount_paid NUMERIC DEFAULT 0,
  status TEXT DEFAULT 'Pending',
  lot_closed INTEGER DEFAULT 0,
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ,
  cancelled_by TEXT,
  cancel_reason TEXT
);

-- Money paid to farmers: against a patti, or on account (advance) with no patti
CREATE TABLE IF NOT EXISTS farmer_payments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  payment_no TEXT NOT NULL,
  settlement_id TEXT,
  farmer_name TEXT NOT NULL,
  date DATE NOT NULL,
  amount NUMERIC NOT NULL,
  mode TEXT NOT NULL DEFAULT 'Cash',
  reference TEXT,
  narration TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_farmer_settlements_lot ON farmer_settlements(tenant_id, lot_id);
CREATE INDEX IF NOT EXISTS idx_farmer_settlements_farmer ON farmer_settlements(tenant_id, farmer_name);
CREATE INDEX IF NOT EXISTS idx_farmer_payments_farmer ON farmer_payments(tenant_id, farmer_name);
CREATE INDEX IF NOT EXISTS idx_farmer_payments_settlement ON farmer_payments(settlement_id);

-- ---- Phase 2: dated cash & bank book, cancellation with reversal, party links ----
-- (The server also adds these on start-up and back-fills older rows; see migratePhase2Data in db.js)
CREATE TABLE IF NOT EXISTS buyer_receipts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  receipt_no TEXT NOT NULL,
  account_id TEXT NOT NULL,
  party_id TEXT,
  party_name TEXT NOT NULL,
  date DATE NOT NULL,
  amount NUMERIC NOT NULL,
  mode TEXT,
  money_mode TEXT DEFAULT 'cash',
  reference TEXT,
  narration TEXT,
  status TEXT DEFAULT 'Active',
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ,
  cancelled_by TEXT,
  cancel_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_buyer_receipts_account ON buyer_receipts(tenant_id, account_id);
CREATE TABLE IF NOT EXISTS app_migrations (id TEXT PRIMARY KEY, applied_at TEXT);

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS opening_bank NUMERIC DEFAULT 0;
ALTER TABLE cash_transactions ADD COLUMN IF NOT EXISTS date DATE;
ALTER TABLE cash_transactions ADD COLUMN IF NOT EXISTS mode TEXT DEFAULT 'cash';
ALTER TABLE cash_transactions ADD COLUMN IF NOT EXISTS ref_type TEXT;
ALTER TABLE cash_transactions ADD COLUMN IF NOT EXISTS ref_id TEXT;
ALTER TABLE cash_transactions ADD COLUMN IF NOT EXISTS party_id TEXT;
ALTER TABLE cash_transactions ADD COLUMN IF NOT EXISTS account_head TEXT;
ALTER TABLE cash_transactions ADD COLUMN IF NOT EXISTS voucher_no TEXT;
ALTER TABLE cash_transactions ADD COLUMN IF NOT EXISTS reversal_of TEXT;
ALTER TABLE cash_transactions ADD COLUMN IF NOT EXISTS reversed_by TEXT;
ALTER TABLE cash_transactions ADD COLUMN IF NOT EXISTS created_by TEXT;
ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'Active';
ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS reversal_of TEXT;
ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS money_synced INTEGER DEFAULT 0;
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'Active';
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS voucher_no TEXT;
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS party_id TEXT;
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS cancelled_by TEXT;
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
ALTER TABLE arrivals ADD COLUMN IF NOT EXISTS farmer_party_id TEXT;
ALTER TABLE arrivals ADD COLUMN IF NOT EXISTS driver_paid NUMERIC DEFAULT 0;
ALTER TABLE arrivals ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE arrivals ADD COLUMN IF NOT EXISTS cancelled_by TEXT;
ALTER TABLE arrivals ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
ALTER TABLE sales_lots ADD COLUMN IF NOT EXISTS farmer_party_id TEXT;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS party_id TEXT;
ALTER TABLE farmer_payments ADD COLUMN IF NOT EXISTS reversal_of TEXT;
ALTER TABLE farmer_payments ADD COLUMN IF NOT EXISTS reversed INTEGER DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_cash_tx_book ON cash_transactions(tenant_id, mode, date);
CREATE INDEX IF NOT EXISTS idx_cash_tx_ref ON cash_transactions(tenant_id, ref_type, ref_id);
CREATE INDEX IF NOT EXISTS idx_journal_voucher ON journal_entries(tenant_id, voucher_no);
CREATE INDEX IF NOT EXISTS idx_split_sales_tenant_lot ON split_sales(tenant_id, lot_id);
CREATE INDEX IF NOT EXISTS idx_crate_tx_tenant ON crate_transactions(tenant_id, entity_type);
CREATE INDEX IF NOT EXISTS idx_farmer_payments_no ON farmer_payments(tenant_id, payment_no);

-- Phase 3: weight trade, wastage / shortage, market fee payer, paged lists
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS market_fee_payer TEXT DEFAULT 'farmer';
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS rate_basis TEXT DEFAULT 'unit';
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS gross_weight NUMERIC;
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS tare_weight NUMERIC;
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS net_weight NUMERIC;
ALTER TABLE split_sales ADD COLUMN IF NOT EXISTS market_fee_amount NUMERIC DEFAULT 0;
ALTER TABLE sales_lots ADD COLUMN IF NOT EXISTS wastage_qty INTEGER DEFAULT 0;
ALTER TABLE farmer_settlements ADD COLUMN IF NOT EXISTS wastage_qty INTEGER DEFAULT 0;
-- The farmer's party on pattis and payments (two farmers with the same name stay apart)
ALTER TABLE farmer_settlements ADD COLUMN IF NOT EXISTS farmer_party_id TEXT;
ALTER TABLE farmer_payments ADD COLUMN IF NOT EXISTS farmer_party_id TEXT;
CREATE TABLE IF NOT EXISTS lot_adjustments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lot_id TEXT NOT NULL,
  date DATE NOT NULL,
  quantity INTEGER NOT NULL,
  type TEXT DEFAULT 'wastage',
  reason TEXT,
  status TEXT DEFAULT 'Active',
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ,
  cancelled_by TEXT,
  cancel_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_lot_adjustments_lot ON lot_adjustments(tenant_id, lot_id);
CREATE INDEX IF NOT EXISTS idx_arrivals_tenant_date ON arrivals(tenant_id, date);
CREATE INDEX IF NOT EXISTS idx_split_sales_tenant_date ON split_sales(tenant_id, date);
CREATE INDEX IF NOT EXISTS idx_sales_lots_tenant_status ON sales_lots(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_buyer_receipts_party ON buyer_receipts(tenant_id, party_id);

-- Freight paid to drivers, one row per payment (allocations: JSON of trips paid), so it can be cancelled
CREATE TABLE IF NOT EXISTS driver_payments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  voucher_no TEXT NOT NULL,
  date DATE NOT NULL,
  driver_name TEXT NOT NULL,
  truck_no TEXT,
  amount NUMERIC NOT NULL,
  mode TEXT,
  money_mode TEXT DEFAULT 'cash',
  narration TEXT,
  allocations TEXT,
  status TEXT DEFAULT 'Active',
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ,
  cancelled_by TEXT,
  cancel_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_driver_payments_truck ON driver_payments(tenant_id, truck_no);

-- PIN / password reset: temporary PIN must be changed at next login; "Forgot PIN" requests
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_pin INTEGER DEFAULT 0;
CREATE TABLE IF NOT EXISTS password_reset_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  tenant_id TEXT,
  note TEXT,
  status TEXT DEFAULT 'Pending',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  resolved_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_requests(user_id, status);

-- ---- Phase 4: plans ----
-- The server moves old Monthly/Yearly plans to Pro (at least 30 days each) on its first start
-- and records it in app_migrations (id 'plans_v2'); nothing to run for that here.
-- Plan limits count gaadi entries per month
CREATE INDEX IF NOT EXISTS idx_arrivals_tenant_created ON arrivals(tenant_id, created_at);

-- ---- Super admin console: website enquiries ----
-- Email given on the website form (optional), so the super admin can reply by email
ALTER TABLE demo_leads ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE demo_leads ADD COLUMN IF NOT EXISTS updated_at TEXT;
-- Every email reply and internal note on an enquiry, oldest first
CREATE TABLE IF NOT EXISTS lead_replies (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  to_address TEXT,
  subject TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  provider_id TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_replies_lead ON lead_replies(lead_id, created_at);

-- ---- Super admin console: website settings (text, contact, sections, SEO, prices) ----
-- One row per setting; value is JSON. No row = the built-in default.
CREATE TABLE IF NOT EXISTS site_settings (
  setting_key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT,
  updated_by TEXT
);

-- ---- Super admin console: blog (public at /blog) ----
-- body is simple Markdown (## headings, **bold**, lists, links); times are ISO text
CREATE TABLE IF NOT EXISTS blog_posts (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  excerpt TEXT,
  body TEXT NOT NULL,
  cover_image TEXT,
  language TEXT DEFAULT 'en',
  status TEXT DEFAULT 'draft',
  seo_title TEXT,
  seo_description TEXT,
  author_name TEXT,
  published_at TEXT,
  created_at TEXT,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_blog_posts_status ON blog_posts(status, published_at);

-- ---- Super admin console: plan expiry follow-ups (calls / WhatsApp reminders noted) ----
CREATE TABLE IF NOT EXISTS tenant_followups (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  note TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_tenant_followups_tenant ON tenant_followups(tenant_id, created_at);

-- ---- Extras (crates, chambers, driver freight, agent): the owner's switches, and the super admin's
-- per-agency 'on' / 'off' over the plan (JSON { "showCrates": "on" }, see server/utils/extras.js) ----
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS workspace_config TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS onboarding_completed INTEGER DEFAULT 1;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS feature_overrides TEXT;

-- ---- Super admin console: keys for Razorpay / email, saved encrypted (see server/utils/secrets.js) ----
CREATE TABLE IF NOT EXISTS app_secrets (
  secret_key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT,
  updated_by TEXT
);

-- ---- Super admin console: server and browser errors (see server/utils/errorLog.js) ----
CREATE TABLE IF NOT EXISTS error_logs (
  id TEXT PRIMARY KEY,
  source TEXT,
  status INTEGER,
  message TEXT,
  detail TEXT,
  path TEXT,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_error_logs_created ON error_logs(created_at);

-- Plan payments: the invoice as issued (seller, buyer, tax split)
ALTER TABLE payments ADD COLUMN IF NOT EXISTS invoice_data TEXT;