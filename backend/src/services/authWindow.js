const { createHmac, randomInt } = require('node:crypto');
const { prisma } = require('../config/prisma');
const { env } = require('../config/env');

const enabled = env.nodeEnv === 'production' || process.env.AUTH_DISTRIBUTED_RATE_LIMIT === 'true';

async function admit(scope, identity, maximum, windowMs = env.rateLimit.authWindowMs) {
  if (!enabled) return { allowed: true };
  const key = createHmac('sha256', env.jwtAccessSecret).update(scope + ':' + identity).digest('hex');
  const [entry] = await prisma.$queryRaw`INSERT INTO public.auth_request_window AS old (key_hash, expires_at, attempts)
    VALUES (${key}, now() + ${windowMs} * interval '1 millisecond', 1)
    ON CONFLICT (key_hash) DO UPDATE SET
      attempts = CASE WHEN old.expires_at <= now() THEN 1 ELSE LEAST(old.attempts + 1, ${maximum + 1}) END,
      expires_at = CASE WHEN old.expires_at <= now() THEN EXCLUDED.expires_at ELSE old.expires_at END
    RETURNING attempts, greatest(0, (extract(epoch FROM (expires_at - now())) * 1000)::int) AS "retryMs"`;
  if (randomInt(100) === 0) {
    await prisma.$executeRaw`DELETE FROM public.auth_request_window WHERE key_hash IN (
      SELECT key_hash FROM public.auth_request_window WHERE expires_at <= now() ORDER BY expires_at
      LIMIT 200 FOR UPDATE SKIP LOCKED)`;
  }
  return { allowed: entry.attempts <= maximum, retryMs: entry.retryMs };
}

module.exports = { admit };
