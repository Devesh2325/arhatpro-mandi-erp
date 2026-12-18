// A full copy of the database as JSON (gzipped), for the super admin to download
// (Business & payments → System) and for the daily backup email.
// It holds every agency's data, logins (PIN / password hashes only) and payments: keep it private.
// Saved keys (app_secrets) are left out; they are encrypted with this server's secret anyway.

const zlib = require('zlib');
const { query } = require('../database/db');

const SKIP_TABLES = new Set(['app_secrets']);
const SAFE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

async function listTables() {
  let rows;
  try {
    rows = await query(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
  } catch {
    rows = await query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`);
  }
  return rows.map((r) => r.name).filter((n) => SAFE_NAME.test(n) && !SKIP_TABLES.has(n)).sort();
}

async function buildBackup() {
  const tables = {};
  const counts = {};
  for (const name of await listTables()) {
    const rows = await query(`SELECT * FROM ${name}`);
    tables[name] = rows;
    counts[name] = rows.length;
  }
  return { app: 'ArhatPro', format: 1, createdAt: new Date().toISOString(), counts, tables };
}

// → { buffer (gzipped JSON), filename, counts }
async function buildBackupFile() {
  const data = await buildBackup();
  const buffer = zlib.gzipSync(Buffer.from(JSON.stringify(data), 'utf8'));
  const stamp = data.createdAt.slice(0, 16).replace(/[:T]/g, '-');
  return { buffer, filename: `arhatpro-backup-${stamp}.json.gz`, counts: data.counts };
}

module.exports = { buildBackup, buildBackupFile, listTables };
