// Operator-side command. Run in a private, interactive terminal.
const { randomBytes } = require('node:crypto');
const { createInterface } = require('node:readline/promises');
const { stdin, stdout } = require('node:process');

function base32(bytes) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{1,5}/g).map((part) => alphabet[Number.parseInt(part.padEnd(5, '0'), 2)]).join('');
}

async function main() {
  if (!stdin.isTTY || !stdout.isTTY || !['--generate', '--replace-recovery'].includes(process.argv[2])) {
    throw new Error('Use --generate or --replace-recovery from a private interactive terminal.');
  }
  if (process.argv[2] === '--generate') {
    const key = randomBytes(20);
    console.log('Render OWNER_TOTP_SECRET (hex):', key.toString('hex'));
    console.log('Authenticator manual setup key (Base32):', base32(key));
    console.log('Use a time-based account called Midhunya’s Petals with SHA-1, 6 digits, and 30 seconds. Keep both values private.');
    return;
  }

  const { prisma } = require('../src/config/prisma');
  const { env } = require('../src/config/env');
  const { hashToken } = require('../src/utils/token');
  const input = createInterface({ input: stdin, output: stdout });
  try {
    const owner = await prisma.user.findUnique({ where: { email: env.adminEmail }, select: { id: true, role: true } });
    if (owner?.role !== 'ADMIN') throw new Error('Configured owner not found.');
    const response = await input.question('Rotate all recovery codes and revoke all owner sessions on the configured database? Type REPLACE: ');
    if (response !== 'REPLACE') return;
    const codes = Array.from({ length: 10 }, () => randomBytes(16).toString('hex'));
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: owner.id }, data: { authVersion: { increment: 1 } } });
      await tx.refreshToken.deleteMany({ where: { userId: owner.id } });
      await tx.passwordResetToken.deleteMany({ where: { userId: owner.id } });
      await tx.$executeRaw`DELETE FROM billing.session WHERE user_id = ${owner.id}`;
      await tx.$executeRaw`DELETE FROM billing.recovery_code WHERE user_id = ${owner.id}`;
      await tx.$executeRaw`DELETE FROM billing.owner_factor WHERE user_id = ${owner.id}`;
      await tx.$executeRaw`DELETE FROM billing.login_attempts WHERE user_id = ${owner.id}`;
      for (const code of codes) {
        await tx.$executeRaw`INSERT INTO billing.recovery_code (user_id, digest) VALUES (${owner.id}, ${hashToken(code)})`;
      }
    });
    console.log('Store these single-use recovery codes in a private password manager:');
    for (const code of codes) console.log(code);
  } finally {
    input.close();
    await prisma.$disconnect();
  }
}
main().catch((error) => {
  console.error('Owner factor enrollment failed:', error.code || error.name);
  process.exitCode = 1;
});
