const jwt = require('jsonwebtoken');

const COOKIE_NAME = 'settleu_session';
const FLASH_COOKIE = 'settleu_flash';
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 14;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) {
    throw new Error(
      'SESSION_SECRET must be set to a strong random string (>= 16 chars).'
    );
  }
  return s;
}

function signSession(payload) {
  return jwt.sign(payload, secret(), { expiresIn: '14d' });
}

function readSession(req) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return null;
  try {
    return jwt.verify(token, secret());
  } catch {
    return null;
  }
}

function loginUser(res, user) {
  const token = signSession({ uid: user.id });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE_MS,
    path: '/',
  });
}

function logoutUser(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

function setFlash(res, type, message) {
  const value = Buffer.from(JSON.stringify({ type, message })).toString('base64url');
  res.cookie(FLASH_COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 30_000,
    path: '/',
  });
}

function consumeFlash(req, res) {
  const raw = req.cookies?.[FLASH_COOKIE];
  if (!raw) return null;
  res.clearCookie(FLASH_COOKIE, { path: '/' });
  try {
    return JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

module.exports = {
  COOKIE_NAME,
  FLASH_COOKIE,
  signSession,
  readSession,
  loginUser,
  logoutUser,
  setFlash,
  consumeFlash,
};
