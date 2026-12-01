const { createHmac, timingSafeEqual } = require('node:crypto');
const { prisma } = require('../config/prisma');
const { env } = require('../config/env');
const { ApiError } = require('../utils/apiError');
const { hashToken } = require('../utils/token');

const secret = process.env.OWNER_TOTP_SECRET || '';
const hasOwnerFactor = /^[a-f\d]{40}$/i.test(secret);
const ownerOnly = (user) => Boolean(user && user.role === 'ADMIN' && user.isActive && user.email === env.adminEmail);
const invalidCode = () => new ApiError(401, 'Enter a valid authenticator or unused recovery code.');

function totpAt(key, step, digits = 6) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = digest.at(-1) & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % (10 ** digits)).padStart(digits, '0');
}

async function countOwnerAttempt(email) {
  if (!hasOwnerFactor || email !== env.adminEmail) return;
  const [result] = await prisma.$queryRaw`
    INSERT INTO billing.login_attempts AS previous (user_id, window_start, attempts)
    SELECT "id", now(), 1 FROM public."User" WHERE "email" = ${email} AND "role" = 'ADMIN'
    ON CONFLICT (user_id) DO UPDATE SET
      attempts = CASE WHEN previous.window_start < now() - interval '5 minutes' THEN 1 ELSE LEAST(previous.attempts + 1, 9) END,
      window_start = CASE WHEN previous.window_start < now() - interval '5 minutes' THEN now() ELSE previous.window_start END
    RETURNING attempts`;
  if (result?.attempts > 8) throw new ApiError(429, 'Too many sign-in attempts. Try again in five minutes.');
}

async function verifyOwnerFactor(user, code, db = prisma) {
  if (!ownerOnly(user)) throw new ApiError(403, 'Owner access required');
  if (!hasOwnerFactor) throw new ApiError(503, 'Owner authentication has not been configured.');
  if (typeof code !== 'string') throw invalidCode();
  const value = code.trim();
  if (/^[a-f\d]{32}$/i.test(value)) {
    const affected = await db.$executeRaw`UPDATE billing.recovery_code SET used_at = now()
      WHERE user_id = ${user.id} AND digest = ${hashToken(value.toLowerCase())} AND used_at IS NULL`;
    if (affected === 1) return;
    throw invalidCode();
  }
  if (!/^\d{6}$/.test(value)) throw invalidCode();
  const now = Math.floor(Date.now() / 30_000);
  const key = Buffer.from(secret, 'hex');
  const step = [now + 1, now, now - 1].find((candidate) =>
    timingSafeEqual(Buffer.from(value), Buffer.from(totpAt(key, candidate))));
  if (step === undefined) throw invalidCode();

  const affected = await db.$executeRaw`
    INSERT INTO billing.owner_factor AS previous (user_id, last_step) VALUES (${user.id}, ${step})
    ON CONFLICT (user_id) DO UPDATE SET last_step = EXCLUDED.last_step
    WHERE previous.last_step < EXCLUDED.last_step`;
  if (affected !== 1) throw invalidCode();
}

module.exports = { countOwnerAttempt, hasOwnerFactor, ownerOnly, totpAt, verifyOwnerFactor };
