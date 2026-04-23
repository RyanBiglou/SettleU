const db = require('../db');

async function recordAttempt(key, ok) {
  await db.query('INSERT INTO login_attempts (key, ok) VALUES ($1, $2)', [key, ok]);
}

async function recentFailures(key, windowMinutes = 15) {
  const r = await db.one(
    `SELECT COUNT(*)::int AS c
       FROM login_attempts
      WHERE key = $1
        AND ok  = FALSE
        AND created_at > NOW() - ($2 || ' minutes')::interval`,
    [key, String(windowMinutes)]
  );
  return r?.c || 0;
}

async function isLocked(key, threshold = 8, windowMinutes = 15) {
  const fails = await recentFailures(key, windowMinutes);
  return fails >= threshold;
}

function clientKey(req, suffix = '') {
  const ip =
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.ip ||
    req.socket?.remoteAddress ||
    'unknown';
  return `${ip}${suffix ? '|' + suffix : ''}`;
}

module.exports = { recordAttempt, recentFailures, isLocked, clientKey };
