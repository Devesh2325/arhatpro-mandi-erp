// Vercel Serverless Function entry point for ArhatPro Mandi ERP API
process.env.VERCEL = process.env.VERCEL || '1';
let app;
try {
  app = require('../server/index');
} catch (loadErr) {
  console.error('Fatal: Failed to load Express backend in Vercel Serverless Function:', loadErr);
}

module.exports = (req, res) => {
  try {
    if (!app) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        error: 'Backend initialization failed. Check server logs and verify DATABASE_URL in Vercel Settings -> Environment Variables.',
        system: 'ArhatPro Vercel Gateway'
      }));
    }

    // Restore full path if Vercel internal router rewrote to /api
    const orig = req.headers['x-matched-path'] || req.headers['x-forwarded-uri'] || req.originalUrl;
    if (orig && (req.url === '/api' || req.url === '/api/' || req.url.startsWith('/api?')) && orig.startsWith('/api')) {
      const queryPart = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      req.url = orig.includes('?') ? orig : (orig + queryPart);
    }
    return app(req, res);
  } catch (err) {
    console.error('Vercel API Invocation Error:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        error: `Serverless Function Error: ${err.message || String(err)}`,
        hint: 'Please ensure DATABASE_URL is configured in Vercel Settings -> Environment Variables.'
      }));
    }
  }
};

