require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { doubleCsrf } = require('csrf-csrf');

const db = require('./db');
const { readSession, consumeFlash } = require('./lib/session');

const authRoutes = require('./routes/auth');
const listingRoutes = require('./routes/listings');
const messageRoutes = require('./routes/messages');

const app = express();
const PORT = process.env.PORT || 3000;

if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
  app.set('trust proxy', 1);
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'", "'unsafe-inline'"],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
        'img-src': ["'self'", 'data:', 'https:', 'blob:'],
        'connect-src': ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

app.use(express.urlencoded({ extended: true, limit: '256kb' }));
app.use(express.json({ limit: '256kb' }));
app.use(cookieParser(process.env.SESSION_SECRET));

const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadsDir));

const {
  doubleCsrfProtection,
  generateToken: generateCsrfToken,
} = doubleCsrf({
  getSecret: () => process.env.SESSION_SECRET || 'dev-secret-change-me',
  getSessionIdentifier: (req) => {
    const s = readSession(req);
    return s?.uid ? `uid:${s.uid}` : (req.cookies?.settleu_csrf_sid || 'anon');
  },
  cookieName:
    process.env.NODE_ENV === 'production'
      ? '__Host-settleu.x-csrf-token'
      : 'settleu.x-csrf-token',
  cookieOptions: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  },
  size: 64,
  ignoredMethods: ['GET', 'HEAD', 'OPTIONS'],
  getTokenFromRequest: (req) => req.body?._csrf || req.headers['x-csrf-token'],
});

app.use(async (req, res, next) => {
  try {
    await db.migrate();
  } catch (err) {
    console.error('[migrate]', err);
  }

  if (!req.cookies?.settleu_csrf_sid) {
    const sid = require('crypto').randomBytes(18).toString('hex');
    res.cookie('settleu_csrf_sid', sid, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 1000 * 60 * 60 * 24 * 30,
    });
    req.cookies.settleu_csrf_sid = sid;
  }

  res.locals.currentUser = null;
  res.locals.unreadCount = 0;
  res.locals.flash = consumeFlash(req, res);
  res.locals.path = req.path;
  res.locals.csrfToken = '';

  const session = readSession(req);
  if (session?.uid) {
    try {
      const user = await db.one(
        'SELECT id, email, name, email_verified_at FROM users WHERE id = $1',
        [session.uid]
      );
      if (user) {
        res.locals.currentUser = user;
        const row = await db.one(
          `SELECT COUNT(*)::int AS c
             FROM messages m
             JOIN conversations c ON c.id = m.conversation_id
            WHERE m.sender_id <> $1
              AND m.read_at IS NULL
              AND (c.buyer_id = $1 OR c.seller_id = $1)`,
          [user.id]
        );
        res.locals.unreadCount = row?.c || 0;
      }
    } catch (err) {
      console.error('[session] user lookup failed:', err.message);
    }
  }

  try {
    res.locals.csrfToken = generateCsrfToken(req, res);
  } catch (err) {
    console.error('[csrf] token generation failed:', err.message);
  }
  next();
});

app.use(doubleCsrfProtection);

app.use('/', authRoutes);
app.use('/listings', listingRoutes);
app.use('/messages', messageRoutes);

app.get('/', async (req, res, next) => {
  try {
    const { term, maxPrice, bedrooms, q } = req.query;

    const clauses = ["l.status = 'active'"];
    const params = [];
    const add = (clause, value) => {
      params.push(value);
      clauses.push(clause.replace('$?', `$${params.length}`));
    };

    if (term) add('l.term = $?', term);
    if (maxPrice) add('l.price <= $?', Number(maxPrice));
    if (bedrooms) add('l.bedrooms >= $?', Number(bedrooms));
    if (q) {
      params.push(`%${q}%`);
      const i = params.length;
      clauses.push(
        `(l.title ILIKE $${i} OR l.description ILIKE $${i} OR l.address ILIKE $${i} OR l.neighborhood ILIKE $${i})`
      );
    }

    const sql = `
      SELECT l.*, u.name AS seller_name
        FROM listings l
        JOIN users u ON u.id = l.user_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY l.created_at DESC
       LIMIT 60`;

    const listings = await db.all(sql, params);
    res.render('home', {
      title: 'SettleU — Sublet with fellow Bears',
      listings,
      filters: { term: term || '', maxPrice: maxPrice || '', bedrooms: bedrooms || '', q: q || '' },
    });
  } catch (err) {
    next(err);
  }
});

app.use((req, res) => {
  res.status(404).render('error', { title: 'Not Found', code: 404, message: 'This page wandered off campus.' });
});

app.use((err, req, res, next) => {
  if (err && (err.code === 'EBADCSRFTOKEN' || err.code === 'ERR_BAD_CSRF_TOKEN' || /csrf/i.test(err.message || ''))) {
    console.warn('[csrf] blocked:', err.code, '-', err.message, '| path:', req.path);
    return res
      .status(403)
      .render('error', { title: 'Session expired', code: 403, message: 'Your form session expired — please refresh and try again.' });
  }
  console.error(err);
  res
    .status(500)
    .render('error', { title: 'Something went wrong', code: 500, message: err.message || 'Server error' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`SettleU running on http://localhost:${PORT}`);
  });
}

module.exports = app;
