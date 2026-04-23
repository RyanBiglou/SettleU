const { setFlash } = require('../lib/session');

function requireAuth(req, res, next) {
  if (!res.locals.currentUser) {
    setFlash(res, 'error', 'Please sign in to continue.');
    res.cookie('settleu_return_to', req.originalUrl, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 5 * 60 * 1000,
      path: '/',
    });
    return res.redirect('/login');
  }
  next();
}

function requireVerified(req, res, next) {
  const u = res.locals.currentUser;
  if (!u) {
    setFlash(res, 'error', 'Please sign in to continue.');
    return res.redirect('/login');
  }
  if (!u.email_verified_at) {
    setFlash(res, 'error', 'Please verify your berkeley.edu email first.');
    return res.redirect('/verify');
  }
  next();
}

module.exports = { requireAuth, requireVerified };
