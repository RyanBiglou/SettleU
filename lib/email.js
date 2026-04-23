const { Resend } = require('resend');

const apiKey = process.env.RESEND_API_KEY;
const resend = apiKey ? new Resend(apiKey) : null;

const FROM = process.env.EMAIL_FROM || 'SettleU <onboarding@resend.dev>';

function appUrl() {
  return (
    process.env.APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null) ||
    'http://localhost:3000'
  );
}

async function sendVerificationEmail({ to, name, token }) {
  const verifyUrl = `${appUrl()}/verify/${encodeURIComponent(token)}`;

  const subject = 'Verify your SettleU account';
  const text =
    `Hi ${name.split(' ')[0]},\n\n` +
    `Welcome to SettleU. Confirm your berkeley.edu email to start posting and messaging:\n\n` +
    `${verifyUrl}\n\n` +
    `This link expires in 24 hours. If you didn't create an account, ignore this email.\n\n` +
    `— SettleU`;

  const html = `
    <div style="font-family: -apple-system, system-ui, sans-serif; max-width:520px; margin:0 auto; padding:24px; color:#1a1a1a;">
      <div style="background:#FDB515; padding:20px 24px; border-radius:16px 16px 0 0;">
        <div style="font-family: Georgia, 'Times New Roman', serif; font-size:28px; color:#003262;">SettleU</div>
        <div style="font-size:11px; letter-spacing:2px; text-transform:uppercase; color:#003262; opacity:0.8;">Berkeley Sublets</div>
      </div>
      <div style="background:#fff; border:1px solid #eadca4; border-top:none; padding:24px; border-radius:0 0 16px 16px;">
        <h1 style="font-size:22px; color:#003262; margin:0 0 12px;">Verify your email</h1>
        <p style="line-height:1.5;">Hi ${escapeHtml(name.split(' ')[0])} — confirm your <strong>berkeley.edu</strong> email to start posting and messaging on SettleU.</p>
        <p style="margin:24px 0;">
          <a href="${verifyUrl}" style="display:inline-block; background:#003262; color:#FDB515; text-decoration:none; padding:12px 20px; border-radius:10px; font-weight:700;">Verify my email</a>
        </p>
        <p style="font-size:12px; color:#666;">Or paste this link in your browser:<br/><span style="word-break:break-all; color:#003262;">${verifyUrl}</span></p>
        <hr style="border:none; border-top:1px solid #eee; margin:20px 0;" />
        <p style="font-size:11px; color:#999;">Link expires in 24 hours. If you didn't sign up, ignore this email.</p>
      </div>
    </div>`;

  if (!resend) {
    console.log('[email:DEV] Verification link for', to, '→', verifyUrl);
    return { devMode: true, verifyUrl };
  }

  const { error } = await resend.emails.send({ from: FROM, to, subject, text, html });
  if (error) throw new Error(`Resend error: ${error.message || JSON.stringify(error)}`);
  return { sent: true };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

module.exports = { sendVerificationEmail, appUrl };
