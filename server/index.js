const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { initSchema } = require('./database/db');
const {
  sanitizeInputMiddleware,
  buildCorsOptions,
  apiLimiter,
  sendSafeError
} = require('./middleware/security');

const app = express();
const PORT = process.env.PORT || 5000;
const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

// Disable Express fingerprinting and configure proxy trust for rate limiting
app.disable('x-powered-by');
app.set('trust proxy', 1);
if (isProd) {
  app.set('env', 'production');
}

// 1. Security Headers (Helmet + Strict CSP)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      // Razorpay Checkout: script from checkout.razorpay.com, payment form in an api.razorpay.com frame
      scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
      frameSrc: ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
      connectSrc: ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: process.env.VERCEL ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false,
  frameguard: { action: 'deny' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  hsts: process.env.VERCEL ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false
}));

// Permissions Policy Header
app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self "https://api.razorpay.com")');
  next();
});

// 2. Strict CORS Allowlist
const corsOptions = buildCorsOptions();
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// 3. Body size limits & input sanitization (XSS / Prototype Pollution Defense)
// The exact request bytes are kept for signature checks (Razorpay webhook)
app.use(express.json({ limit: '1mb', verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(sanitizeInputMiddleware);

// 4. Block direct probes to sensitive files, dotfiles, internal server/test folders, and legacy paths
app.use((req, res, next) => {
  const p = (req.path || '').toLowerCase();
  if (
    p.includes('/.') ||
    p.endsWith('.env') ||
    p.includes('.sqlite') ||
    p.endsWith('.sql') ||
    p.endsWith('.ps1') ||
    p.endsWith('.bat') ||
    p.endsWith('.log') ||
    p.startsWith('/server') ||
    p.startsWith('/tests') ||
    p.startsWith('/node_modules') ||
    p === '/package.json' ||
    p === '/package-lock.json' ||
    p === '/vercel.json' ||
    p.endsWith('.md') ||
    p.endsWith('.yml') ||
    p.endsWith('.yaml') ||
    p === '/admin.html' ||
    p === '/admin' ||
    p.startsWith('/admin/')
  ) {
    return res.status(404).json({ error: 'Not found.' });
  }
  next();
});

// 5. Preserve original path across Vercel Serverless rewrites
app.use((req, res, next) => {
  const orig = req.headers['x-matched-path'] || req.headers['x-forwarded-uri'] || req.originalUrl;
  if (orig && (req.url === '/api' || req.url === '/api/' || req.url.startsWith('/api?')) && orig.startsWith('/api')) {
    const queryPart = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    req.url = orig.includes('?') ? orig : (orig + queryPart);
  }
  next();
});

// 6. Rate Limiting across /api endpoints
app.use('/api', apiLimiter);

// robots.txt and sitemap.xml (locally at their own paths, on Vercel through a rewrite to /api?seo=…)
const systemRoutes = require('./routes/system');
app.use(systemRoutes.seoFiles);

// 7. API Routes
const authRoutes = require('./routes/auth');
const tenantRoutes = require('./routes/tenants');
const tradeRoutes = require('./routes/trade');
const ledgerRoutes = require('./routes/ledger');
const adminRoutes = require('./routes/admin');
const leadRoutes = require('./routes/leads');
const paymentRoutes = require('./routes/payments');
const settlementRoutes = require('./routes/settlements');
const siteRoutes = require('./routes/site');
const { refreshSiteSettings } = require('./utils/siteSettings');

// Website settings the super admin changed (incl. plan prices, limits, GST and saved keys) are re-read
// every 30 seconds at most, so every server instance charges and shows the current ones
app.use('/api', async (req, res, next) => {
  if (req.path !== '/health' && req.path !== '/' && req.path !== '') {
    try { await refreshSiteSettings(); } catch (e) { /* keeps the last known settings */ }
  }
  next();
});

app.use('/api/site', siteRoutes);
app.use('/api/blog', require('./routes/blog'));
app.use('/api/auth', authRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/tenants', tenantRoutes);
app.use('/api/trade', tradeRoutes);
app.use('/api/ledger', ledgerRoutes);
app.use('/api/settlements', settlementRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/leads', leadRoutes);
// Browser crash reports and the daily job
app.use('/api', systemRoutes);

// Health Check (no internal infra details exposed)
const healthHandler = (req, res) => {
  res.json({
    status: 'healthy',
    service: 'ArhatPro API',
    timestamp: new Date().toISOString()
  });
};
app.get('/api/health', healthHandler);
app.get('/health', healthHandler);
app.get('/api', healthHandler);

// Handle routing based on environment
app.all('/api/*', (req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

if (!process.env.VERCEL) {
  const clientBuildPath = path.resolve(__dirname, '../client/dist');
  app.use(express.static(clientBuildPath, {
    dotfiles: 'deny',
    etag: true,
    index: 'index.html'
  }));

  app.get('*', (req, res) => {
    res.sendFile(path.join(clientBuildPath, 'index.html'), (err) => {
      if (err) {
        res.status(404).json({ error: 'Frontend build not found.' });
      }
    });
  });
}

// 8. Global Production-Safe Error Handler (turns off debug stack/CORS leaks)
app.use((err, req, res, next) => {
  if (err && err.message && err.message.startsWith('CORS policy')) {
    return res.status(403).json({ error: 'Origin not allowed.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON request payload.' });
  }
  return sendSafeError(res, err, 'Unable to process request.', err.status || 500);
});

// Start Server if running directly as main entry point
if (require.main === module && !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`🚀 ArhatPro Backend API Running on http://localhost:${PORT} (mode: ${isProd ? 'production' : 'development'})`);
  });

  initSchema()
    .then(() => {
      console.log('📦 Relational SQL Schema: Verified');
    })
    .catch(async (err) => {
      console.warn('Database Initialization Warning:', err.message);
      const { initSqlite, initSchema: initSqSchema } = require('./database/db');
      if (typeof initSqlite === 'function') {
        try {
          initSqlite();
          await initSqSchema();
          console.log('✓ SQLite Database fallback initialized and ready');
        } catch (sqErr) {
          console.error('Failed to init SQLite fallback:', sqErr.message);
        }
      }
    });
}

module.exports = app;
