const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const db = require('../db');
const { loginUser, logoutUser, setFlash } = require('../lib/session');
const { sendVerificationEmail } = require('../lib/email');
const { recordAttempt, isLocked, clientKey } = require('../lib/rateLimit');

const router = express.Router();

const BERKELEY_EMAIL = /^[a-z0-9._%+-]+@berkeley\.edu$/i;

function newVerifyToken() {
  return crypto.randomBytes(32).toString('hex');
}

router.get('/register', (req, res) => {
  if (res.locals.currentUser) return res.redirect('/');
  res.render('register', { title: 'Create your account', form: {}, error: null });
});

router.post('/register', async (req, res, next) => {
  try {
    const name = (req.body.name || '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';

    const form = { name, email };
    const fail = (msg) =>
      res.status(400).render('register', { title: 'Create your account', form, error: msg });

    if (!name || name.length < 2) return fail('Please enter your full name.');
    if (!BERKELEY_EMAIL.test(email)) return fail('You must register with a berkeley.edu email address.');
    if (password.length < 8) return fail('Password must be at least 8 characters.');

    const existing = await db.one('SELECT id FROM users WHERE email = $1', [email]);
    if (existing) return fail('An account with that email already exists.');

    const hash = await bcrypt.hash(password, 10);
    const token = newVerifyToken();
    const user = await db.one(
      `INSERT INTO users (email, password_hash, name, verify_token, verify_sent_at)
       VALUES ($1, $2, $3, $4, NOW())
       RETURNING id, email, name`,
      [email, hash, name, token]
    );

    try {
      await sendVerificationEmail({ to: email, name, token });
    } catch (err) {
      console.error('[register] email send failed:', err.message);
    }

    loginUser(res, user);
    setFlash(res, 'success', `Welcome, ${name.split(' ')[0]}! Check your berkeley.edu inbox to verify.`);
    res.redirect('/verify');
  } catch (err) {
    next(err);
  }
});

router.get('/login', (req, res) => {
  if (res.locals.currentUser) return res.redirect('/');
  res.render('login', { title: 'Sign in', form: {}, error: null });
});

router.post('/login', async (req, res, next) => {
  try {
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';
    const form = { email };

    const ipKey = clientKey(req, 'login');
    const emailKey = `email:${email}`;

    if (await isLocked(ipKey) || await isLocked(emailKey)) {
      return res
        .status(429)
        .render('login', { title: 'Sign in', form, error: 'Too many failed attempts. Try again in 15 minutes.' });
    }

    const user = await db.one('SELECT * FROM users WHERE email = $1', [email]);
    const ok = user ? await bcrypt.compare(password, user.password_hash) : false;

    if (!ok) {
      await recordAttempt(ipKey, false);
      await recordAttempt(emailKey, false);
      return res
        .status(401)
        .render('login', { title: 'Sign in', form, error: 'Invalid email or password.' });
    }

    await recordAttempt(ipKey, true);
    loginUser(res, user);

    const returnTo = req.cookies?.settleu_return_to || '/';
    res.clearCookie('settleu_return_to', { path: '/' });
    setFlash(res, 'success', `Welcome back, ${user.name.split(' ')[0]}.`);
    res.redirect(returnTo);
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (req, res) => {
  logoutUser(res);
  res.redirect('/');
});

router.get('/verify', async (req, res) => {
  const u = res.locals.currentUser;
  if (!u) return res.redirect('/login');
  if (u.email_verified_at) return res.redirect('/');
  res.render('verify', { title: 'Verify your email', resent: req.query.resent === '1' });
});

router.post('/verify/resend', async (req, res, next) => {
  try {
    const u = res.locals.currentUser;
    if (!u) return res.redirect('/login');
    if (u.email_verified_at) return res.redirect('/');

    const throttleKey = clientKey(req, `resend:${u.id}`);
    if (await isLocked(throttleKey, 3, 10)) {
      setFlash(res, 'error', 'Please wait a few minutes before resending.');
      return res.redirect('/verify');
    }

    const token = newVerifyToken();
    await db.query(
      'UPDATE users SET verify_token = $1, verify_sent_at = NOW() WHERE id = $2',
      [token, u.id]
    );

    try {
      await sendVerificationEmail({ to: u.email, name: u.name, token });
    } catch (err) {
      console.error('[verify:resend] email send failed:', err.message);
    }
    await recordAttempt(throttleKey, false);

    res.redirect('/verify?resent=1');
  } catch (err) {
    next(err);
  }
});

router.get('/verify/:token', async (req, res, next) => {
  try {
    const token = req.params.token;
    const user = await db.one(
      `SELECT * FROM users WHERE verify_token = $1
         AND verify_sent_at > NOW() - INTERVAL '24 hours'`,
      [token]
    );
    if (!user) {
      return res
        .status(400)
        .render('error', { title: 'Invalid link', code: 400, message: 'That verification link is invalid or expired.' });
    }

    await db.query(
      `UPDATE users SET email_verified_at = NOW(), verify_token = NULL WHERE id = $1`,
      [user.id]
    );

    loginUser(res, user);
    setFlash(res, 'success', 'Email verified! You can now post and message.');
    res.redirect('/');
  } catch (err) {
    next(err);
  }
});

module.exports = router;
