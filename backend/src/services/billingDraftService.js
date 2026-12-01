const { prisma } = require('../config/prisma');
const { ApiError } = require('../utils/apiError');
const { uuid } = require('./billingService');

const bad = () => new ApiError(400, 'Check the draft details.');
const stale = () => new ApiError(409, 'This draft changed on another device. Open the saved version before continuing.');
const maximumDraftBytes = 140_000;
const maxVersion = 1_000_000;
const fieldLimits = {
  customerId: 36, customerName: 100, customerPhone: 30, billDate: 10, dueDate: 10,
  kind: 6, initialPayment: 12, method: 20, notes: 800, replaces: 36,
};
const lineLimits = { name: 120, quantity: 4, rate: 12, description: 800 };

function cleanFields(input, limits) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad();
  return Object.fromEntries(Object.entries(limits).map(([key, length]) => {
    const value = input[key] ?? '';
    if (typeof value !== 'string' || value.length > length) throw bad();
    return [key, value];
  }));
}

function clean(payload) {
  const body = cleanFields(payload, fieldLimits);
  if (!Array.isArray(payload.lines) || payload.lines.length < 1 || payload.lines.length > 100) throw bad();
  body.lines = payload.lines.map((line) => cleanFields(line, lineLimits));
  body.confirmDuplicate = payload.confirmDuplicate === true;
  const serialized = JSON.stringify(body);
  if (Buffer.byteLength(serialized) > maximumDraftBytes) throw bad();
  return serialized;
}

function versionOf(input) {
  if (!Number.isInteger(input) || input < 0 || input >= maxVersion) throw bad();
  return input;
}

async function saveDraft(owner, draftId, version, payload) {
  const id = uuid(draftId, 'Draft');
  const current = versionOf(version);
  const encoded = clean(payload);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'invoice:' + id}, 0))`;
    const [alreadyFinalized] = await tx.$queryRaw`SELECT id FROM billing.invoice WHERE idem_key = ${id}::uuid`;
    if (alreadyFinalized) throw new ApiError(409, 'This draft has already been finalized.');
    await tx.$executeRaw`DELETE FROM billing.draft WHERE owner_id = ${owner} AND updated_at < now() - interval '7 days'`;
    const [existing] = await tx.$queryRaw`SELECT version, body = ${encoded}::jsonb AS same
      FROM billing.draft WHERE id = ${id}::uuid AND owner_id = ${owner}`;
    if (existing && existing.version === current + 1 && existing.same) return { id, version: existing.version };
    if (existing ? existing.version !== current : current !== 0) throw stale();
    if (!existing) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'draft-limit:' + owner}, 0))`;
      const [count] = await tx.$queryRaw`SELECT count(*)::int AS total FROM billing.draft WHERE owner_id = ${owner}`;
      if (count.total >= 30) throw new ApiError(422, 'Finish or discard a saved draft before creating another.');
    }
    const [result] = await tx.$queryRaw`INSERT INTO billing.draft (id, owner_id, version, body)
      VALUES (${id}::uuid, ${owner}, ${current + 1}, ${encoded}::jsonb)
      ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, body = EXCLUDED.body, updated_at = now()
      WHERE billing.draft.owner_id = ${owner} AND billing.draft.version = ${current}
      RETURNING id, version`;
    if (!result) throw stale();
    return result;
  });
}

async function listDrafts(owner) {
  return prisma.$queryRaw`SELECT id, version, body, updated_at AS "updatedAt"
    FROM billing.draft WHERE owner_id = ${owner} AND updated_at >= now() - interval '7 days'
    ORDER BY updated_at DESC LIMIT 30`;
}

async function discardDraft(owner, draftId, version) {
  const id = uuid(draftId, 'Draft');
  const touched = await prisma.$executeRaw`DELETE FROM billing.draft
    WHERE id = ${id}::uuid AND owner_id = ${owner} AND version = ${versionOf(version)}`;
  if (!touched) throw stale();
  return { ok: true };
}

module.exports = { discardDraft, listDrafts, saveDraft };
