const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { put, del } = require('@vercel/blob');

const hasBlob = !!process.env.BLOB_READ_WRITE_TOKEN;

async function uploadListingImage({ buffer, originalName, mimetype }) {
  const ext = (path.extname(originalName) || '').toLowerCase() || guessExt(mimetype);
  const key = `listings/${crypto.randomBytes(12).toString('hex')}${ext}`;

  if (hasBlob) {
    const res = await put(key, buffer, {
      access: 'public',
      contentType: mimetype,
      addRandomSuffix: false,
    });
    return res.url;
  }

  const dir = path.join(process.cwd(), 'uploads');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const local = path.join(dir, path.basename(key));
  fs.writeFileSync(local, buffer);
  return `/uploads/${path.basename(key)}`;
}

async function deleteListingImage(url) {
  if (!url) return;
  try {
    if (url.startsWith('http')) {
      if (hasBlob) await del(url);
    } else {
      const local = path.join(process.cwd(), url.replace(/^\//, ''));
      fs.unlink(local, () => {});
    }
  } catch (err) {
    console.warn('[blob] delete failed:', err.message);
  }
}

function guessExt(mime) {
  if (!mime) return '.jpg';
  if (mime.includes('png')) return '.png';
  if (mime.includes('webp')) return '.webp';
  if (mime.includes('gif')) return '.gif';
  return '.jpg';
}

module.exports = { uploadListingImage, deleteListingImage, hasBlob };
