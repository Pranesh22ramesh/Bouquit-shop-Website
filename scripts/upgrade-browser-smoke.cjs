const assert = require('node:assert/strict');
const { randomBytes, createHash } = require('node:crypto');
const { mkdir, readFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium } = require('playwright');

// Start the isolated checkout server and both frontends before running.
const base = 'http://127.0.0.1:5000';
const billingOrigin = 'http://127.0.0.1:4184';
const publicOrigin = 'http://127.0.0.1:4173';
const artifactDir = join(tmpdir(), 'petals-upgrade', 'after');
const db = process.env.TEST_DATABASE_URL;
if (!db || !/^postgresql:\/\/[^/]+@127\.0\.0\.1:\d+\/security_test(?:_[a-z0-9]+)?(?:\?.*)?$/.test(db)) {
  throw new Error('Set TEST_DATABASE_URL to the isolated loopback security test database.');
}
process.env.DATABASE_URL = db;
const { PrismaClient } = require('../backend/node_modules/@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const fixtures = JSON.parse(await readFile(join(tmpdir(), 'shop-web-security-fixtures.json'), 'utf8'));
  assert.equal(fixtures.base, base);
  assert.equal(fixtures.adminEmail, 'security-owner@example.com');
  const owner = await prisma.user.findUniqueOrThrow({ where: { email: fixtures.adminEmail } });
  const code = randomBytes(16).toString('hex');
  const digest = createHash('sha256').update(code).digest('hex');
  await prisma.$executeRaw`INSERT INTO billing.recovery_code (user_id, digest) VALUES (${owner.id}, ${digest})`;
  await mkdir(artifactDir, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
  const page = await browser.newPage();
  const failures = [];
  page.on('pageerror', (error) => failures.push(error.message));
  await page.addInitScript(() => {
    window.violations = [];
    addEventListener('securitypolicyviolation', ({ violatedDirective }) => window.violations.push(violatedDirective));
  });
  const capture = async (name) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Horizontal overflow: ' + name);
    await page.screenshot({ path: join(artifactDir, name + '.png'), fullPage: true });
    assert.deepEqual(await page.evaluate(() => window.violations), [], name);
  };
  try {
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [route, title, file] of [
        ['/', /Flowers for the moments/, 'home'],
        ['/gallery', /Find flowers/, 'catalog'],
        ['/bridal-studio', /Bridal flower studio/, 'bridal'],
        ['/bouquet-studio', /Build your own bouquet/, 'bouquet'],
        ['/unknown-flower-path', /Page not found/, '404'],
      ]) {
        await page.goto(publicOrigin + route, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: title }).waitFor();
        const consent = page.getByRole('button', { name: 'Essential only', exact: true });
        if (await consent.isVisible()) await consent.click();
        if (file === 'catalog') await page.getByText(/Page 1 of/).waitFor();
        if (file === '404') assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex, follow');
        await capture('public-' + file + '-' + width);
      }
    }
    await page.goto(publicOrigin + '/bouquet-studio');
    await page.getByLabel('Preferred flowers').fill('Roses');
    await page.getByRole('button', { name: 'Review request' }).click();
    assert.match(await page.getByRole('link', { name: 'Continue in WhatsApp' }).getAttribute('href'), /Roses/);

    await page.goto(billingOrigin);
    await page.getByLabel('Email').fill(fixtures.adminEmail);
    await page.getByLabel('Password').fill(fixtures.adminPassword);
    await page.getByLabel('Authenticator or recovery code').fill(code);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('heading', { name: 'Dashboard' }).waitFor();
    await page.getByText('Actual collections').waitFor();
    await capture('billing-dashboard-390');
    await page.setViewportSize({ width: 1440, height: 900 });
    await capture('billing-dashboard-1440');
    await page.getByRole('navigation', { name: 'Billing' }).getByRole('button', { name: 'New Bill' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Synthetic Browser Customer');
    await page.getByLabel('Phone', { exact: true }).fill('+919' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0'));
    await page.getByLabel('Particulars').fill('Hand Bouquet');
    await page.getByLabel(/Rate/).fill('75.25');
    await page.context().setOffline(true);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await page.getByText(/Draft queued in this tab/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Finalize bill' }).isDisabled(), true);
    await page.context().setOffline(false);
    await page.getByText('Offline draft synced.').waitFor();
    await capture('billing-new-invoice-1440');
    await page.getByRole('button', { name: 'Finalize bill' }).click();
    await page.getByRole('heading', { name: /MP-.*Paid/ }).waitFor();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
    await (await download).saveAs(join(artifactDir, 'synthetic-cash-bill.pdf'));
    await capture('billing-finalized-1440');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('heading', { name: 'Owner sign-in' }).waitFor();
    assert.deepEqual(failures, []);
    console.log('Edge verified 15 public viewports, quote preview, owner sign-in, dashboard, offline draft sync, cash bill, PDF download and sign-out.');
  } finally {
    await browser.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
