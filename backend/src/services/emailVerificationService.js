const { randomBytes } = require('node:crypto');
const { prisma } = require('../config/prisma');
const { env } = require('../config/env');
const { hashToken } = require('../utils/token');
const { ApiError } = require('../utils/apiError');
const { sendVerificationEmail } = require('./resetEmailService');

const required = process.env.CUSTOMER_EMAIL_VERIFICATION === 'true';
const invalid = () => new ApiError(400, 'This verification link is invalid, expired or already used.');

async function issue(userId) {
  const token = randomBytes(32).toString('base64url');
  const email = await prisma.$transaction(async (tx) => {
    const [user] = await tx.$queryRaw`SELECT "email", "isActive", "emailVerificationRequired", "emailVerifiedAt"
      FROM public."User" WHERE "id" = ${userId} FOR UPDATE`;
    if (!user?.isActive || !user.emailVerificationRequired || user.emailVerifiedAt) return null;
    const expiresAt = new Date(Date.now() + 30 * 60_000);
    const entry = { tokenHash: hashToken(token), email: user.email, expiresAt };
    await tx.emailVerificationToken.upsert({ where: { userId }, create: { userId, ...entry }, update: entry });
    return user.email;
  });
  if (!email) return { verificationDelivery: 'not-required' };
  try {
    await sendVerificationEmail(email, token);
    return { verificationDelivery: 'sent', ...(env.nodeEnv === 'test' ? { verificationToken: token } : {}) };
  } catch {
    return { verificationDelivery: 'failed' };
  }
}

async function verify(token) {
  const tokenHash = hashToken(token);
  return prisma.$transaction(async (tx) => {
    const entry = await tx.emailVerificationToken.findUnique({ where: { tokenHash } });
    if (!entry || entry.expiresAt <= new Date()) throw invalid();
    const [user] = await tx.$queryRaw`SELECT "email", "isActive" FROM public."User"
      WHERE "id" = ${entry.userId} FOR UPDATE`;
    if (!user?.isActive || user.email !== entry.email) throw invalid();
    const consumed = await tx.emailVerificationToken.deleteMany({
      where: { tokenHash, userId: entry.userId, expiresAt: { gt: new Date() } },
    });
    if (consumed.count !== 1) throw invalid();
    await tx.user.update({ where: { id: entry.userId }, data: { emailVerifiedAt: new Date() } });
  });
}

module.exports = { issue, required, verify };
