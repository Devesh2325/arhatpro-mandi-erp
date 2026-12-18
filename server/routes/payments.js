// Online plan payments through Razorpay Standard Checkout.
//
// Flow:  POST /order   → server prices the plan and creates a Razorpay order
//        (browser)     → Razorpay Checkout takes the payment
//        POST /verify  → server checks Razorpay's signature, confirms the payment
//                        with Razorpay, then activates the plan
//        POST /webhook → Razorpay tells the server directly (covers a closed tab)
//
// Keys: saved by the super admin (Business & payments → Razorpay), else the environment
//   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET (optional).
// Test keys (rzp_test_…) take no real money.

const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { query, queryOne, run, withTransaction } = require('../database/db');
const { authenticate } = require('../middleware/auth');
const { sendSafeError } = require('../middleware/security');
const { verifyTenantAccess } = require('../utils/tenantAccess');
const { quotePlan, normalizeCycle, gstPct, PLAN_PRICES } = require('../utils/plans');
const { applySubscription } = require('../utils/subscription');
const { getSecret } = require('../utils/secrets');
const { refreshSiteSettings, businessInUse } = require('../utils/siteSettings');
const { buildInvoice, financialYear, formatInvoiceNo } = require('../utils/invoice');

const RAZORPAY_API = process.env.RAZORPAY_API_BASE || 'https://api.razorpay.com/v1';

function gatewayConfig() {
  const keyId = getSecret('razorpay_key_id');
  const keySecret = getSecret('razorpay_key_secret');
  return {
    enabled: Boolean(keyId && keySecret),
    keyId,
    keySecret,
    testMode: keyId.startsWith('rzp_test_'),
    webhookSecret: getSecret('razorpay_webhook_secret')
  };
}

// Razorpay REST call with basic auth and a timeout (keys: the ones in use, or the ones given, for a test)
async function razorpay(method, path, body, keys) {
  const { keyId, keySecret } = keys || gatewayConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${RAZORPAY_API}${path}`, {
      method,
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'),
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(`Razorpay ${method} ${path} failed: ${res.status} ${data?.error?.description || ''}`.trim());
      err.gateway = true;
      err.status = res.status;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

// Constant-time comparison of two hex HMAC strings
function safeEqualHex(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

const hmacHex = (secret, payload) => crypto.createHmac('sha256', secret).update(payload).digest('hex');

const toPaise = (rupees) => Math.round(Number(rupees) * 100);

function notConfigured(res) {
  return res.status(503).json({
    error: 'Online payment is not set up yet. Please contact support to activate your plan.',
    code: 'PAYMENTS_NOT_CONFIGURED'
  });
}

// Mark a payment paid and activate its plan exactly once (verify and webhook may race).
async function markPaidAndActivate(paymentId, razorpayPaymentId, method) {
  // Read outside the transaction: a settings read waiting on it from inside would never finish
  const settings = await refreshSiteSettings();
  return withTransaction(async () => {
    const claimed = await run(
      `UPDATE payments SET status = 'paid', razorpay_payment_id = ?, paid_at = CURRENT_TIMESTAMP, error_reason = NULL
       WHERE id = ? AND status <> 'paid'`,
      [razorpayPaymentId, paymentId]
    );
    const row = await queryOne(`SELECT * FROM payments WHERE id = ?`, [paymentId]);
    if (!claimed.changes) {
      return { row, alreadyProcessed: true };
    }

    const quote = quotePlan(row.plan, row.billing_cycle);
    const validUntil = await applySubscription(row.tenant_id, quote, {
      paymentMethod: method ? `RAZORPAY_${String(method).toUpperCase()}` : 'RAZORPAY',
      amountPaid: Number(row.amount)
    });
    const { invoiceNo, invoiceData } = await issueInvoice({ ...row, valid_until: validUntil, razorpay_payment_id: razorpayPaymentId }, settings);
    await run(`UPDATE payments SET invoice_no = ?, valid_until = ?, invoice_data = ? WHERE id = ?`, [invoiceNo, validUntil, invoiceData, paymentId]);
    return { row: { ...row, status: 'paid', invoice_no: invoiceNo, valid_until: validUntil, invoice_data: invoiceData }, alreadyProcessed: false };
  });
}

// Next invoice number of the financial year ("AP/26-27/00012"; test payments "TAP/…", kept apart),
// and the invoice as issued, saved with the payment
async function issueInvoice(row, settings) {
  const business = businessInUse(settings);
  const now = new Date();
  const prefix = (Number(row.test_mode) ? 'T' : '') + business.invoicePrefix;
  const fy = financialYear(now);
  const stem = `${prefix}/${fy}/`;
  const last = await query(`SELECT invoice_no FROM payments WHERE invoice_no LIKE ?`, [`${stem}%`]);
  const serial = last.reduce((max, r) => Math.max(max, parseInt(String(r.invoice_no).slice(stem.length), 10) || 0), 0) + 1;
  const invoiceNo = formatInvoiceNo(prefix, fy, serial);
  const tenant = await queryOne(`SELECT firm_name, proprietor, shop_no, mandi_name, gstin, phone FROM tenants WHERE id = ?`, [row.tenant_id]);
  const invoice = buildInvoice({
    payment: { ...row, paid_at: now.toISOString() },
    tenant,
    business,
    contact: settings.contact,
    invoiceNo,
    issuedAt: now.toISOString()
  });
  return { invoiceNo, invoiceData: JSON.stringify(invoice) };
}

// The invoice of a paid payment: the one saved when it was paid, or (older payments) built now
async function invoiceFor(row) {
  if (row.invoice_data) {
    try { return JSON.parse(row.invoice_data); } catch (e) { /* rebuild below */ }
  }
  const settings = await refreshSiteSettings();
  const tenant = await queryOne(`SELECT firm_name, proprietor, shop_no, mandi_name, gstin, phone FROM tenants WHERE id = ?`, [row.tenant_id]);
  return buildInvoice({ payment: row, tenant, business: businessInUse(settings), contact: settings.contact });
}

const publicPayment = (row) => ({
  id: row.id,
  plan: row.plan,
  billingCycle: row.billing_cycle,
  baseAmount: Number(row.base_amount),
  taxAmount: Number(row.tax_amount),
  amount: Number(row.amount),
  currency: row.currency,
  status: row.status,
  testMode: Boolean(Number(row.test_mode)),
  invoiceNo: row.invoice_no,
  validUntil: row.valid_until,
  razorpayPaymentId: row.razorpay_payment_id,
  createdAt: row.created_at,
  paidAt: row.paid_at
});

// 1. Is online payment available? (Key ID is public by design; the secret never leaves the server.)
router.get('/config', authenticate, (req, res) => {
  const cfg = gatewayConfig();
  res.json({
    enabled: cfg.enabled,
    keyId: cfg.enabled ? cfg.keyId : null,
    testMode: cfg.enabled && cfg.testMode,
    gstPct: gstPct(),
    prices: PLAN_PRICES
  });
});

// 2. Create a Razorpay order for a plan (agency admin of that agency)
router.post('/order', authenticate, async (req, res) => {
  try {
    const cfg = gatewayConfig();
    if (!cfg.enabled) return notConfigured(res);

    const tenantId = req.body.tenantId || req.user.tenantId;
    if (!tenantId) return res.status(400).json({ error: 'No agency selected.' });
    const access = await verifyTenantAccess(req, tenantId, { requireAdmin: true });
    if (!access.allowed) return res.status(access.status).json({ error: access.error });

    const quote = quotePlan(req.body.plan, normalizeCycle(req.body.billingCycle));
    if (!quote) return res.status(400).json({ error: 'Invalid subscription plan.' });
    if (quote.total <= 0) {
      return res.status(400).json({ error: 'The Free plan does not need a payment.', code: 'FREE_PLAN' });
    }

    const paymentId = 'PAY-' + Date.now() + crypto.randomBytes(3).toString('hex');
    const order = await razorpay('POST', '/orders', {
      amount: toPaise(quote.total),
      currency: 'INR',
      receipt: paymentId.slice(0, 40),
      notes: { tenant_id: tenantId, plan: quote.plan, billing_cycle: quote.billingCycle, payment_ref: paymentId }
    });

    await run(
      `INSERT INTO payments (id, tenant_id, user_id, plan, billing_cycle, base_amount, tax_amount, amount, currency, test_mode, razorpay_order_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, 'created')`,
      [paymentId, tenantId, req.user.id, quote.plan, quote.billingCycle, quote.base, quote.tax, quote.total, cfg.testMode ? 1 : 0, order.id]
    );

    const tenant = access.tenant;
    const email = req.user.email && !/@mandi\.in$/i.test(req.user.email) ? req.user.email : undefined;
    res.json({
      paymentId,
      keyId: cfg.keyId,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      testMode: cfg.testMode,
      quote,
      prefill: { name: tenant.proprietor || req.user.name, contact: tenant.phone || req.user.phone, email },
      firmName: tenant.firm_name
    });
  } catch (err) {
    if (err.gateway) return sendSafeError(res, err, 'Payment gateway is not responding. Please try again.', 502);
    return sendSafeError(res, err, 'Could not start the payment.');
  }
});

// 3. Verify the checkout result and activate the plan
router.post('/verify', authenticate, async (req, res) => {
  try {
    const cfg = gatewayConfig();
    if (!cfg.enabled) return notConfigured(res);

    const { razorpay_order_id: orderId, razorpay_payment_id: rzpPaymentId, razorpay_signature: signature } = req.body || {};
    if (!orderId || !rzpPaymentId || !signature) {
      return res.status(400).json({ error: 'Incomplete payment details.' });
    }

    const row = await queryOne(`SELECT * FROM payments WHERE razorpay_order_id = ?`, [orderId]);
    if (!row) return res.status(404).json({ error: 'Payment order not found.' });
    const access = await verifyTenantAccess(req, row.tenant_id);
    if (!access.allowed) return res.status(access.status).json({ error: access.error });

    // Razorpay signs "order_id|payment_id" with the key secret
    if (!safeEqualHex(hmacHex(cfg.keySecret, `${orderId}|${rzpPaymentId}`), signature)) {
      await run(`UPDATE payments SET status = 'failed', error_reason = ? WHERE id = ? AND status <> 'paid'`, ['Signature mismatch', row.id]);
      return res.status(400).json({ error: 'Payment could not be verified. If money was deducted, it will be refunded automatically.', code: 'SIGNATURE_INVALID' });
    }

    if (row.status === 'paid') {
      return res.json({ message: 'Payment already confirmed.', payment: publicPayment(row) });
    }

    // Confirm with Razorpay itself: right order, right amount, money captured
    let payment = await razorpay('GET', `/payments/${encodeURIComponent(rzpPaymentId)}`);
    if (payment.order_id !== orderId || Number(payment.amount) !== toPaise(row.amount)) {
      await run(`UPDATE payments SET status = 'failed', error_reason = ? WHERE id = ? AND status <> 'paid'`, ['Amount or order mismatch', row.id]);
      return res.status(400).json({ error: 'Payment amount does not match the order.', code: 'AMOUNT_MISMATCH' });
    }
    if (payment.status === 'authorized') {
      // Account set to manual capture: capture now
      payment = await razorpay('POST', `/payments/${encodeURIComponent(rzpPaymentId)}/capture`, { amount: payment.amount, currency: payment.currency });
    }
    if (payment.status !== 'captured') {
      return res.status(402).json({ error: `Payment is ${payment.status}. The plan will activate once the payment completes.`, code: 'NOT_CAPTURED' });
    }

    const result = await markPaidAndActivate(row.id, rzpPaymentId, payment.method);
    res.json({
      message: result.alreadyProcessed ? 'Payment already confirmed.' : `Payment received. ${row.plan} plan is active.`,
      payment: publicPayment(result.row)
    });
  } catch (err) {
    if (err.gateway) return sendSafeError(res, err, 'Could not confirm the payment with Razorpay. Please try again in a minute.', 502);
    return sendSafeError(res, err, 'Could not confirm the payment.');
  }
});

// 4. Record a cancelled / failed checkout (for the payment history)
router.post('/failed', authenticate, async (req, res) => {
  try {
    const { orderId, reason } = req.body || {};
    if (!orderId) return res.status(400).json({ error: 'Order is required.' });
    const row = await queryOne(`SELECT id, tenant_id FROM payments WHERE razorpay_order_id = ?`, [orderId]);
    if (!row) return res.status(404).json({ error: 'Payment order not found.' });
    const access = await verifyTenantAccess(req, row.tenant_id);
    if (!access.allowed) return res.status(access.status).json({ error: access.error });
    await run(
      `UPDATE payments SET status = 'failed', error_reason = ? WHERE id = ? AND status = 'created'`,
      [String(reason || 'Cancelled').slice(0, 200), row.id]
    );
    res.json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Could not update the payment.');
  }
});

// 5. Payment history of an agency
router.get('/history', authenticate, async (req, res) => {
  try {
    const tenantId = req.query.tenantId || req.user.tenantId;
    if (!tenantId) return res.json([]);
    const access = await verifyTenantAccess(req, tenantId);
    if (!access.allowed) return res.status(access.status).json({ error: access.error });
    const rows = await query(`SELECT * FROM payments WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50`, [tenantId]);
    res.json(rows.map(publicPayment));
  } catch (err) {
    return sendSafeError(res, err, 'Could not load payments.');
  }
});

// 5b. The invoice of one paid payment (anyone in that agency)
router.get('/:id/invoice', authenticate, async (req, res) => {
  try {
    const row = await queryOne(`SELECT * FROM payments WHERE id = ?`, [req.params.id]);
    if (!row || row.status !== 'paid') return res.status(404).json({ error: 'Invoice not found.' });
    const access = await verifyTenantAccess(req, row.tenant_id);
    if (!access.allowed) return res.status(access.status).json({ error: access.error });
    res.json(await invoiceFor(row));
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the invoice.');
  }
});

// 6. Razorpay webhook (Dashboard → Webhooks → events: payment.captured, order.paid)
router.post('/webhook', async (req, res) => {
  try {
    const cfg = gatewayConfig();
    if (!cfg.enabled || !cfg.webhookSecret) return res.status(503).json({ error: 'Webhook not configured.' });

    const signature = req.headers['x-razorpay-signature'];
    if (!req.rawBody || !signature || !safeEqualHex(hmacHex(cfg.webhookSecret, req.rawBody), signature)) {
      return res.status(400).json({ error: 'Invalid signature.' });
    }

    const event = JSON.parse(req.rawBody.toString('utf8'));
    const entity = event?.payload?.payment?.entity;
    if (!['payment.captured', 'order.paid'].includes(event.event) || !entity?.order_id) {
      return res.json({ ok: true, ignored: true });
    }

    const row = await queryOne(`SELECT * FROM payments WHERE razorpay_order_id = ?`, [entity.order_id]);
    if (!row) return res.json({ ok: true, ignored: true }); // not an order this app created
    if (Number(entity.amount) !== toPaise(row.amount)) {
      await run(`UPDATE payments SET error_reason = ? WHERE id = ? AND status <> 'paid'`, ['Webhook amount mismatch', row.id]);
      return res.json({ ok: true, ignored: true });
    }

    await markPaidAndActivate(row.id, entity.id, entity.method);
    res.json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Webhook processing failed.');
  }
});

module.exports = router;
module.exports.razorpay = razorpay;
module.exports.gatewayConfig = gatewayConfig;
module.exports.invoiceFor = invoiceFor;
module.exports.publicPayment = publicPayment;
