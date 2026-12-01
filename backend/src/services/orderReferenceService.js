const sharp = require('sharp');
const { Prisma } = require('@prisma/client');
const { prisma } = require('../config/prisma');
const { ApiError } = require('../utils/apiError');

const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isReferenceId = (value) => typeof value === 'string' && uuidPattern.test(value);
const unavailable = () => new ApiError(409, 'A reference photo is unavailable. Remove that cart item and add it again.');

async function storeReference(userId, file) {
  if (!file?.buffer || file.size > 5 * 1024 * 1024) throw new ApiError(400, 'Choose a reference photo no larger than 5 MB.');
  let clean;
  try {
    clean = await sharp(file.buffer, { limitInputPixels: 20_000_000 }).rotate()
      .resize(1000, 1000, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 76 }).toBuffer();
  } catch { throw new ApiError(400, 'The reference photo could not be decoded.'); }
  if (clean.length > 300_000) throw new ApiError(400, 'Choose a smaller reference photo.');
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'reference:' + userId}, 0))`;
    await tx.$executeRaw`DELETE FROM public.order_reference WHERE id IN (
      SELECT id FROM public.order_reference WHERE order_id IS NULL AND expires_at < now() ORDER BY expires_at LIMIT 25
      FOR UPDATE SKIP LOCKED)`;
    const [count] = await tx.$queryRaw`SELECT count(*)::int AS count FROM public.order_reference
      WHERE uploader_id = ${userId} AND created_at >= now() - interval '1 day'`;
    if (count.count >= 10) throw new ApiError(429, 'Reference photo limit reached for today.');
    const [record] = await tx.$queryRaw`INSERT INTO public.order_reference (uploader_id, image)
      VALUES (${userId}, ${clean}) RETURNING id`;
    return record;
  });
}

async function requireAvailable(userId, id) {
  if (!isReferenceId(id)) throw unavailable();
  const [row] = await prisma.$queryRaw`SELECT 1 FROM public.order_reference
    WHERE id = ${id}::uuid AND uploader_id = ${userId} AND order_id IS NULL AND expires_at > now()`;
  if (!row) throw unavailable();
}

async function claimReferences(tx, ids, userId, orderId) {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  if (unique.some((id) => !isReferenceId(id))) throw unavailable();
  const keys = Prisma.join(unique.map((id) => Prisma.sql`${id}::uuid`));
  const changed = await tx.$executeRaw`UPDATE public.order_reference SET order_id = ${orderId}
    WHERE id IN (${keys}) AND uploader_id = ${userId} AND order_id IS NULL AND expires_at > now()`;
  if (changed !== unique.length) throw unavailable();
}

async function readReference(user, orderId, id) {
  if (!isReferenceId(orderId) || !isReferenceId(id)) throw new ApiError(404, 'Reference photo not found.');
  const [row] = await prisma.$queryRaw`SELECT r.image FROM public.order_reference r
    JOIN public."Order" o ON o."id" = r.order_id
    WHERE o."id" = ${orderId} AND r.id = ${id}::uuid AND (${user.role === 'ADMIN'} OR o."userId" = ${user.id})`;
  if (!row) throw new ApiError(404, 'Reference photo not found.');
  return Buffer.from(row.image);
}

module.exports = { claimReferences, isReferenceId, readReference, requireAvailable, storeReference };
