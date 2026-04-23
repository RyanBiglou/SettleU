const { Pool } = require('pg');

if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) {
  console.warn(
    '[db] No DATABASE_URL or POSTGRES_URL set. Set one in .env (Neon / Vercel Postgres connection string).'
  );
}

const connectionString =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.POSTGRES_PRISMA_URL;

const pool = new Pool({
  connectionString,
  ssl:
    process.env.PGSSLMODE === 'disable'
      ? false
      : { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 30000,
});

async function query(text, params) {
  return pool.query(text, params);
}

async function one(text, params) {
  const r = await pool.query(text, params);
  return r.rows[0] || null;
}

async function all(text, params) {
  const r = await pool.query(text, params);
  return r.rows;
}

let migrated = false;
async function migrate() {
  if (migrated) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id                SERIAL PRIMARY KEY,
      email             TEXT NOT NULL UNIQUE,
      password_hash     TEXT NOT NULL,
      name              TEXT NOT NULL,
      email_verified_at TIMESTAMPTZ,
      verify_token      TEXT,
      verify_sent_at    TIMESTAMPTZ,
      created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS listings (
      id           SERIAL PRIMARY KEY,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title        TEXT    NOT NULL,
      description  TEXT    NOT NULL,
      address      TEXT    NOT NULL,
      neighborhood TEXT,
      price        INTEGER NOT NULL,
      bedrooms     INTEGER NOT NULL DEFAULT 1,
      bathrooms    REAL    NOT NULL DEFAULT 1,
      start_date   DATE    NOT NULL,
      end_date     DATE    NOT NULL,
      term         TEXT    NOT NULL DEFAULT 'summer',
      furnished    BOOLEAN NOT NULL DEFAULT FALSE,
      utilities    BOOLEAN NOT NULL DEFAULT FALSE,
      image_url    TEXT,
      status       TEXT    NOT NULL DEFAULT 'active',
      created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_listings_user   ON listings(user_id);
    CREATE INDEX IF NOT EXISTS idx_listings_term   ON listings(term);
    CREATE INDEX IF NOT EXISTS idx_listings_price  ON listings(price);

    CREATE TABLE IF NOT EXISTS conversations (
      id         SERIAL PRIMARY KEY,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      buyer_id   INTEGER NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
      seller_id  INTEGER NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (listing_id, buyer_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id              SERIAL PRIMARY KEY,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id       INTEGER NOT NULL REFERENCES users(id)         ON DELETE CASCADE,
      body            TEXT    NOT NULL,
      read_at         TIMESTAMPTZ,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_msgs_convo ON messages(conversation_id);

    CREATE TABLE IF NOT EXISTS login_attempts (
      id         SERIAL PRIMARY KEY,
      key        TEXT NOT NULL,
      ok         BOOLEAN NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_login_attempts ON login_attempts(key, created_at);
  `);
  migrated = true;
}

module.exports = { pool, query, one, all, migrate };
