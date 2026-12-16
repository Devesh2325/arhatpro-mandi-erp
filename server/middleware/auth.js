const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { queryOne } = require('../database/db');

let ephemeralDevSecret = null;

function getJwtSecret() {
  const secret = (process.env.JWT_SECRET || '').trim();
  if (secret && secret.length >= 16) {
    return secret;
  }
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  if (isProd) {
    const err = new Error('CRITICAL SECURITY ERROR: JWT_SECRET environment variable is missing or shorter than 16 characters.');
    err.code = 'JWT_SECRET_MISSING';
    throw err;
  }
  if (!ephemeralDevSecret) {
    console.warn('⚠️ JWT_SECRET not set in development env; generating ephemeral CSPRNG session secret.');
    ephemeralDevSecret = crypto.randomBytes(48).toString('hex');
  }
  return ephemeralDevSecret;
}

function signAuthToken(payload, expiresIn = '7d') {
  return jwt.sign(payload, getJwtSecret(), { algorithm: 'HS256', expiresIn });
}

async function authenticate(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || typeof authHeader !== 'string') {
    return res.status(401).json({ error: 'Access token required. Please login.' });
  }

  const parts = authHeader.split(' ');
  const token = parts.length === 2 && parts[0] === 'Bearer' ? parts[1] : null;
  if (!token) {
    return res.status(401).json({ error: 'Malformed authorization token.' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
  } catch (err) {
    if (err && err.code === 'JWT_SECRET_MISSING') {
      return res.status(503).json({ error: 'The server is not configured. Please try again later.', code: 'SERVER_BUSY' });
    }
    return res.status(403).json({ error: 'Invalid or expired session token. Please login again.' });
  }
  if (!decoded || !decoded.id || !decoded.role) {
    return res.status(403).json({ error: 'Invalid session token.' });
  }

  try {
    // Verify user still exists in DB (revokes deleted staff sessions immediately)
    const dbUser = await queryOne(`SELECT id, tenant_id, role, email FROM users WHERE id = ?`, [decoded.id]);
    if (!dbUser) {
      return res.status(401).json({ error: 'Session no longer valid. Please login again.' });
    }

    // Strict Super Admin Identity Check
    const configuredSuperEmail = (process.env.SUPER_ADMIN_EMAIL || 'dmchaturvedi@gmail.com').toLowerCase();
    if (dbUser.role === 'super_admin' && (dbUser.email || '').toLowerCase() !== configuredSuperEmail && dbUser.id !== 'usr-superadmin') {
      return res.status(403).json({ error: 'Unauthorized role.' });
    }

    req.user = {
      ...decoded,
      role: dbUser.role,
      email: dbUser.email,
      tenantId: decoded.isImpersonating && dbUser.role === 'super_admin' ? decoded.tenantId : (decoded.tenantId || dbUser.tenant_id)
    };

    // View-Only Audit Impersonation Guard
    const fullPath = req.originalUrl || req.path || '';
    if (req.user.isImpersonating && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
      if (!fullPath.includes('/impersonate')) {
        return res.status(403).json({
          error: '🔒 View-Only Audit Mode: Cannot modify or mutate data while impersonating an agency. Action blocked.',
          isImpersonating: true
        });
      }
    }

    // Strict Multi-tenant agency switcher via x-tenant-id
    const headerTenantId = req.headers['x-tenant-id'];
    if (!req.user.isImpersonating && headerTenantId && typeof headerTenantId === 'string' && headerTenantId !== req.user.tenantId) {
      if (req.user.role === 'super_admin') {
        req.user.tenantId = headerTenantId;
      } else if (req.user.role === 'shop_admin') {
        const accessible = await queryOne(
          `SELECT id FROM tenants WHERE id = ? AND (owner_user_id = ? OR id = ?)`,
          [headerTenantId, req.user.id, dbUser.tenant_id]
        );
        if (accessible) {
          req.user.tenantId = headerTenantId;
        }
      }
    }

    // Block suspended agencies for non-super-admin users
    if (req.user.role !== 'super_admin' && req.user.tenantId) {
      const tenant = await queryOne(`SELECT status FROM tenants WHERE id = ?`, [req.user.tenantId]);
      if (tenant && tenant.status === 'Suspended') {
        return res.status(403).json({ error: 'Agency workspace is suspended. Contact support.' });
      }
    }
  } catch (err) {
    // The token is valid; the database did not answer (e.g. a slow cold start). Not a sign-out reason.
    console.error('Session check failed:', err && err.message);
    return res.status(503).json({ error: 'The server is busy. Please try again in a moment.', code: 'SERVER_BUSY' });
  }
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Unauthorized: Insufficient permissions for this action.' });
    }
    next();
  };
}

/**
 * Hidden route guard: returns 404 Not Found to unauthorized / non-privileged probes
 * so administrative endpoints are never enumerable by attackers.
 */
function requireHiddenRole(...allowedRoles) {
  return async (req, res, next) => {
    const authHeader = req.headers['authorization'];
    if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      return res.status(404).json({ error: 'Not found.' });
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(404).json({ error: 'Not found.' });
    }
    try {
      const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
      const dbUser = await queryOne(`SELECT id, tenant_id, role, email FROM users WHERE id = ?`, [decoded.id]);
      if (!dbUser || !allowedRoles.includes(dbUser.role)) {
        return res.status(404).json({ error: 'Not found.' });
      }
      req.user = {
        ...decoded,
        role: dbUser.role,
        email: dbUser.email
      };
      next();
    } catch {
      return res.status(404).json({ error: 'Not found.' });
    }
  };
}

module.exports = {
  authenticate,
  requireRole,
  requireHiddenRole,
  signAuthToken,
  getJwtSecret
};
