# SettleU

A sublet marketplace for UC Berkeley students. Verified `@berkeley.edu` accounts can post leases, browse listings, and message each other to negotiate sublets.

Designed to deploy on **Vercel** (serverless), with **Neon Postgres**, **Vercel Blob** for images, and **Resend** for email verification.

## Features

- **Berkeley-only auth with email verification** — `berkeley.edu` regex on signup, bcrypt password hashing, signed-cookie JWT sessions, and a confirmation link sent via Resend. You can't post or message until you click the link.
- **CSRF protection** on every state-changing form (`csrf-csrf`, HMAC double-submit).
- **Login rate limiting** — after 8 failures per IP or per email in 15 minutes, logins are blocked.
- **Helmet** security headers + strict CSP.
- **Listings** — post, browse, filter (keyword, term, max price, bedrooms), view detail, delete your own. Image upload goes to Vercel Blob in production.
- **Direct messaging** — one conversation per `(listing, buyer)`, inbox with unread counts, mark-as-read on open.
- **Berkeley theme** — Cal gold + Berkeley blue, DM Serif Display headings, campanile watermarks. Tailwind v3 built to a static file.

## Stack

- **Runtime**: Node.js + Express, deployed as a single Vercel serverless function (`api/index.js`).
- **Database**: Postgres via `pg` (Neon or Vercel Postgres).
- **Storage**: `@vercel/blob` for listing images.
- **Sessions**: Stateless JWT in an httpOnly cookie (`jsonwebtoken`) — no session store needed, perfect for serverless.
- **CSRF**: `csrf-csrf` double-submit HMAC.
- **Email**: `resend`.
- **Views**: EJS + Tailwind (built, not CDN).

## Local development

Requires Node 18+.

### 1. Get a Postgres database

The easiest path is [Neon](https://neon.tech) (free tier):

1. Sign up, create a project.
2. Copy the connection string that ends with `?sslmode=require`.

### 2. Install + configure

```bash
npm install
cp .env.example .env
```

Then edit `.env` and set:

- `SESSION_SECRET` — `openssl rand -hex 32` (or any long random string).
- `DATABASE_URL` — your Neon / Vercel Postgres connection string.
- `RESEND_API_KEY` — optional. If omitted, verification links are logged to stdout, which is fine for local testing.
- `BLOB_READ_WRITE_TOKEN` — optional. Without it, image uploads fall back to the local `uploads/` folder.

### 3. Build CSS + run

```bash
npm run build:css   # produces public/css/app.css
npm start           # http://localhost:3000
```

Or in dev mode (watches templates + restarts server):

```bash
npm run dev
```

The first request creates all tables automatically.

## Deploying to Vercel

### 1. Push the repo to GitHub

```bash
git init && git add . && git commit -m "initial commit"
git remote add origin https://github.com/<you>/settleu.git
git push -u origin main
```

### 2. Import into Vercel

Go to https://vercel.com/new, import the repo. Accept the detected settings — `vercel.json` already configures build + routing.

### 3. Attach a Postgres database

In the Vercel project:

1. Open **Storage** → **Create** → **Postgres** (runs on Neon).
2. Click **Connect project** — Vercel will inject `DATABASE_URL` / `POSTGRES_URL` into every environment automatically.

### 4. Attach a Blob store

In the Vercel project:

1. **Storage** → **Create** → **Blob** → name it `settleu-uploads`.
2. Click **Connect project** — injects `BLOB_READ_WRITE_TOKEN`.

### 5. Add the remaining env vars

In **Settings** → **Environment Variables**, add for Production + Preview + Development:

| Key | Value |
|---|---|
| `SESSION_SECRET` | 32+ random chars (`openssl rand -hex 32`) |
| `RESEND_API_KEY` | From https://resend.com/api-keys |
| `EMAIL_FROM` | `SettleU <onboarding@resend.dev>` for testing, or `SettleU <noreply@yourdomain.edu>` once you verify a domain in Resend |
| `APP_URL` | (optional) `https://settleu.com` — only if you use a custom domain. Otherwise Vercel auto-detects. |
| `NODE_ENV` | `production` (only for the Production env) |

### 6. Deploy

Vercel will build on push. On first deploy the schema migrates automatically on the first request.

### 7. Configure a custom domain (optional)

Vercel project → **Domains** → add `settleu.com`. Update `EMAIL_FROM` / `APP_URL` to match.

### 8. Verify a sender domain in Resend (important for production)

The default `onboarding@resend.dev` sender is fine for testing but rate-limited to a handful of emails per day. For a public launch, add your domain under https://resend.com/domains, add the DNS records, and change `EMAIL_FROM`.

## Data model

```
users(id, email UNIQUE, password_hash, name,
      email_verified_at, verify_token, verify_sent_at, created_at)

listings(id, user_id, title, description, address, neighborhood,
         price, bedrooms, bathrooms, start_date, end_date, term,
         furnished, utilities, image_url, status, created_at)

conversations(id, listing_id, buyer_id, seller_id, created_at)
  — unique per (listing_id, buyer_id)

messages(id, conversation_id, sender_id, body, read_at, created_at)

login_attempts(id, key, ok, created_at)
```

## Project layout

```
api/index.js          # Vercel serverless entrypoint — re-exports the Express app
server.js             # Express app, middleware, CSRF, home route
vercel.json           # Vercel build + routing

db.js                 # Postgres pool, schema migration

lib/
  session.js          # JWT cookie + flash cookie helpers
  email.js            # Resend verification email
  blob.js             # Vercel Blob uploads (with local-disk dev fallback)
  rateLimit.js        # Postgres-backed login attempt tracking

middleware/auth.js    # requireAuth, requireVerified

routes/
  auth.js             # register, login, logout, verify, resend
  listings.js         # create, view, delete, mine
  messages.js         # inbox, start, chat, reply

views/
  partials/           # head, header, footer
  home.ejs            # browse + filters
  register.ejs
  login.ejs
  verify.ejs
  listings/new.ejs  listings/show.ejs  listings/mine.ejs
  messages/index.ejs  messages/show.ejs
  error.ejs

src/styles.css        # Tailwind input
public/css/app.css    # Tailwind output (built, gitignored)
tailwind.config.js
```

## Security notes

- **JWT secret rotation** — changing `SESSION_SECRET` invalidates all existing sessions. That's the desired behavior on compromise.
- **CSP** is strict-ish but allows inline scripts/styles for now (EJS inline `<script>` tags). Tighten with nonces if you want a clean A+.
- **Blob images are public** — meant for listing photos. Don't upload anything sensitive.
- **No admin panel yet** — moderation must be done via the database.

## Known limitations / next steps

- No image resize / EXIF strip before upload. Pipe through `sharp` for a real launch.
- No pagination beyond a 60-listing cap on the browse page.
- No real-time chat — reply posts reload the page. Swap to pusher/ably (Vercel-friendly) later.
- No "forgot password" flow yet.
- Login attempts and old unverified accounts never get cleaned up. Add a Vercel cron job to expire them.

## Disclaimer

SettleU is not affiliated with the University of California, Berkeley. Always meet in person, verify units, and only sign legitimate sublease agreements.
