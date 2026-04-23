const express = require('express');
const multer = require('multer');

const db = require('../db');
const { requireAuth, requireVerified } = require('../middleware/auth');
const { uploadListingImage, deleteListingImage } = require('../lib/blob');
const { setFlash } = require('../lib/session');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype);
    cb(ok ? null : new Error('Only image files are allowed.'), ok);
  },
});

router.get('/mine', requireAuth, async (req, res, next) => {
  try {
    const rows = await db.all(
      'SELECT * FROM listings WHERE user_id = $1 ORDER BY created_at DESC',
      [res.locals.currentUser.id]
    );
    res.render('listings/mine', { title: 'My listings', listings: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/new', requireVerified, (req, res) => {
  res.render('listings/new', { title: 'Post your sublet', form: {}, error: null });
});

router.post('/new', requireVerified, upload.single('image'), async (req, res, next) => {
  try {
    const b = req.body;
    const form = { ...b };
    const fail = (msg) =>
      res.status(400).render('listings/new', { title: 'Post your sublet', form, error: msg });

    const title = (b.title || '').trim();
    const description = (b.description || '').trim();
    const address = (b.address || '').trim();
    const neighborhood = (b.neighborhood || '').trim();
    const price = Number(b.price);
    const bedrooms = Number(b.bedrooms);
    const bathrooms = Number(b.bathrooms);
    const start_date = b.start_date;
    const end_date = b.end_date;
    const term = b.term || 'summer';
    const furnished = !!b.furnished;
    const utilities = !!b.utilities;

    if (!title) return fail('Title is required.');
    if (description.length < 20) return fail('Description should be at least 20 characters.');
    if (!address) return fail('Address is required.');
    if (!(price > 0)) return fail('Enter a valid monthly price.');
    if (!(bedrooms >= 0)) return fail('Enter a valid bedroom count.');
    if (!(bathrooms > 0)) return fail('Enter a valid bathroom count.');
    if (!start_date || !end_date) return fail('Both start and end dates are required.');
    if (new Date(end_date) <= new Date(start_date)) return fail('End date must be after start date.');

    let image_url = null;
    if (req.file) {
      image_url = await uploadListingImage({
        buffer: req.file.buffer,
        originalName: req.file.originalname,
        mimetype: req.file.mimetype,
      });
    }

    const row = await db.one(
      `INSERT INTO listings
        (user_id, title, description, address, neighborhood, price, bedrooms, bathrooms,
         start_date, end_date, term, furnished, utilities, image_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING id`,
      [
        res.locals.currentUser.id,
        title, description, address, neighborhood, price, bedrooms, bathrooms,
        start_date, end_date, term, furnished, utilities, image_url,
      ]
    );

    setFlash(res, 'success', 'Listing posted!');
    res.redirect(`/listings/${row.id}`);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const listing = await db.one(
      `SELECT l.*, u.name AS seller_name, u.email AS seller_email
         FROM listings l JOIN users u ON u.id = l.user_id
        WHERE l.id = $1`,
      [req.params.id]
    );
    if (!listing) {
      return res.status(404).render('error', { title: 'Not found', code: 404, message: 'That listing does not exist.' });
    }
    const isOwner = res.locals.currentUser?.id === listing.user_id;
    res.render('listings/show', { title: listing.title, listing, isOwner });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/delete', requireAuth, async (req, res, next) => {
  try {
    const listing = await db.one('SELECT * FROM listings WHERE id = $1', [req.params.id]);
    if (!listing) return res.redirect('/');
    if (listing.user_id !== res.locals.currentUser.id) return res.status(403).send('Forbidden');

    await db.query('DELETE FROM listings WHERE id = $1', [listing.id]);
    if (listing.image_url) await deleteListingImage(listing.image_url);

    setFlash(res, 'success', 'Listing removed.');
    res.redirect('/listings/mine');
  } catch (err) {
    next(err);
  }
});

module.exports = router;
