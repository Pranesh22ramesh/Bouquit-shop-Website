const { env } = require('../config/env');
const { ApiError } = require('../utils/apiError');
const assertResetDelivery = () => {
  if (env.nodeEnv === 'test') return;
  if (!process.env.RESEND_API_KEY || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(process.env.MAIL_FROM || '')) {
    throw new ApiError(503, 'Password reset is temporarily unavailable. Please contact the shop.');
  }
};
const sendEmail = async (email, subject, text) => {
  if (env.nodeEnv === 'test') return;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [email], subject, text }),
    });
    if (!response.ok) { console.error('[EMAIL] Delivery rejected', { status: response.status }); throw new Error('Email delivery failed'); }
  } catch (error) {
    // Provider response bodies and reset URLs can contain secrets, so do not log them.
    console.error('[EMAIL] Delivery failed', { type: error.name });
    throw new ApiError(503, 'Email delivery is temporarily unavailable. Please try again later.');
  }
};
const storefront = env.frontendUrl.replace(/\/$/, '');
const sendResetEmail = (email, token) => sendEmail(email, 'Reset your Midhunyas Petals password',
  `Use this link within 30 minutes to reset your password:\n\n${storefront}/reset-password/${token}\n\nIf you did not request this change, ignore this email.`);
const sendVerificationEmail = (email, token) => {
  assertResetDelivery();
  return sendEmail(email, 'Verify your email for Midhunyas Petals',
    `Confirm your email within 30 minutes:\n\n${storefront}/verify-email#${token}\n\nIf you did not request this, ignore this email.`);
};
module.exports = { assertResetDelivery, sendResetEmail, sendVerificationEmail };
