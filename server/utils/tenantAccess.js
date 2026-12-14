const { queryOne } = require('../database/db');

// Can the logged-in user act on this agency? Super admins: any agency.
// Others: only their own agency; requireAdmin additionally needs the shop_admin role.
async function verifyTenantAccess(req, targetTenantId, { requireAdmin = false } = {}) {
  const tenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [targetTenantId]);
  if (!tenant) {
    return { allowed: false, status: 404, error: 'Agency not found.' };
  }
  if (req.user.role === 'super_admin') {
    return { allowed: true, tenant };
  }
  const isMemberOrOwner = req.user.tenantId === targetTenantId || tenant.owner_user_id === req.user.id;
  if (!isMemberOrOwner) {
    return { allowed: false, status: 403, error: 'Access denied: You do not own this agency workspace.' };
  }
  if (requireAdmin && req.user.role !== 'shop_admin') {
    return { allowed: false, status: 403, error: 'Unauthorized: Only Agency Admins can perform this action.' };
  }
  return { allowed: true, tenant };
}

module.exports = { verifyTenantAccess };
