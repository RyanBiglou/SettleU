const express = require('express');
const db = require('../db');
const { requireAuth, requireVerified } = require('../middleware/auth');
const { setFlash } = require('../lib/session');

const router = express.Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const me = res.locals.currentUser.id;
    const conversations = await db.all(
      `SELECT c.id,
              c.listing_id,
              l.title       AS listing_title,
              l.image_url   AS listing_image,
              CASE WHEN c.buyer_id = $1 THEN c.seller_id ELSE c.buyer_id END AS other_id,
              CASE WHEN c.buyer_id = $1 THEN 'seller' ELSE 'buyer' END      AS my_role,
              u.name        AS other_name,
              (SELECT body       FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_body,
              (SELECT created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_time,
              (SELECT COUNT(*)::int FROM messages m
                 WHERE m.conversation_id = c.id AND m.sender_id <> $1 AND m.read_at IS NULL) AS unread
         FROM conversations c
         JOIN listings l ON l.id = c.listing_id
         JOIN users    u ON u.id = CASE WHEN c.buyer_id = $1 THEN c.seller_id ELSE c.buyer_id END
        WHERE c.buyer_id = $1 OR c.seller_id = $1
        ORDER BY COALESCE(
          (SELECT created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1),
          c.created_at
        ) DESC`,
      [me]
    );
    res.render('messages/index', { title: 'Inbox', conversations });
  } catch (err) {
    next(err);
  }
});

router.post('/start/:listingId', requireVerified, async (req, res, next) => {
  try {
    const listingId = Number(req.params.listingId);
    const buyerId = res.locals.currentUser.id;
    const body = (req.body.body || '').trim();

    const listing = await db.one('SELECT * FROM listings WHERE id = $1', [listingId]);
    if (!listing) return res.status(404).send('Listing not found.');
    if (listing.user_id === buyerId) {
      setFlash(res, 'error', "You can't message yourself.");
      return res.redirect(`/listings/${listingId}`);
    }
    if (!body) {
      setFlash(res, 'error', 'Please write a message.');
      return res.redirect(`/listings/${listingId}`);
    }

    let convo = await db.one(
      'SELECT * FROM conversations WHERE listing_id = $1 AND buyer_id = $2',
      [listingId, buyerId]
    );
    if (!convo) {
      convo = await db.one(
        'INSERT INTO conversations (listing_id, buyer_id, seller_id) VALUES ($1,$2,$3) RETURNING *',
        [listingId, buyerId, listing.user_id]
      );
    }

    await db.query(
      'INSERT INTO messages (conversation_id, sender_id, body) VALUES ($1,$2,$3)',
      [convo.id, buyerId, body]
    );

    res.redirect(`/messages/${convo.id}`);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const me = res.locals.currentUser.id;
    const convo = await db.one(
      `SELECT c.*,
              l.title     AS listing_title,
              l.price     AS listing_price,
              l.image_url AS listing_image,
              ub.name     AS buyer_name,
              us.name     AS seller_name
         FROM conversations c
         JOIN listings l ON l.id = c.listing_id
         JOIN users    ub ON ub.id = c.buyer_id
         JOIN users    us ON us.id = c.seller_id
        WHERE c.id = $1`,
      [req.params.id]
    );
    if (!convo || (convo.buyer_id !== me && convo.seller_id !== me)) {
      return res.status(404).render('error', { title: 'Not found', code: 404, message: 'Conversation not found.' });
    }

    await db.query(
      `UPDATE messages SET read_at = NOW()
        WHERE conversation_id = $1 AND sender_id <> $2 AND read_at IS NULL`,
      [convo.id, me]
    );

    const messages = await db.all(
      'SELECT * FROM messages WHERE conversation_id = $1 ORDER BY id ASC',
      [convo.id]
    );

    const otherName = me === convo.buyer_id ? convo.seller_name : convo.buyer_name;
    res.render('messages/show', { title: `Chat with ${otherName}`, convo, messages, otherName });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/reply', requireVerified, async (req, res, next) => {
  try {
    const me = res.locals.currentUser.id;
    const convo = await db.one('SELECT * FROM conversations WHERE id = $1', [req.params.id]);
    if (!convo || (convo.buyer_id !== me && convo.seller_id !== me)) return res.status(404).send('Not found.');

    const body = (req.body.body || '').trim();
    if (body) {
      await db.query(
        'INSERT INTO messages (conversation_id, sender_id, body) VALUES ($1,$2,$3)',
        [convo.id, me, body]
      );
    }
    res.redirect(`/messages/${convo.id}`);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
