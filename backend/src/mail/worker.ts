if(require.main===module)require('../lib/load-env');
import { randomBytes, randomUUID } from 'node:crypto';
import { AccountEmailPurpose, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { tokenHash } from '../auth/security';
import { configuredDelivery, emailLinkOrigin, MailDelivery } from './delivery';

export async function processMailBatch(delivery: MailDelivery, limit = 10) {
  const origin = emailLinkOrigin();
  const totals = { sent: 0, failed: 0, ignored: 0 };
  await prisma.accountMailJob.updateMany({
    where: { status: 'PROCESSING', attempts: { gte: 3 }, leaseExpiresAt: { lt: new Date() } },
    data: { status: 'FAILED', failureCode: 'LEASE_EXHAUSTED', completedAt: new Date() },
  });
  for (let i = 0; i < Math.min(limit, 100); i++) {
    const leaseToken = randomUUID();
    const job = await prisma.$transaction(async tx => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT id FROM "AccountMailJob" WHERE attempts < 3 AND
        (status = 'PENDING' OR (status = 'PROCESSING' AND "leaseExpiresAt" < timezone('UTC', NOW())))
        ORDER BY "createdAt", id FOR UPDATE SKIP LOCKED LIMIT 1`);
      if (!rows[0]) return null;
      return tx.accountMailJob.update({ where: { id: rows[0].id }, data: {
        status: 'PROCESSING', attempts: { increment: 1 }, leaseToken, leaseExpiresAt: new Date(Date.now() + 120000),
      } });
    });
    if (!job) break;
    const raw = randomBytes(32).toString('base64url');
    // Acquire locks in User -> Job -> Token order, also used by redemption.
    const issued = await prisma.$transaction(async tx => {
      if (!job.userId || job.credentialVersion === null || job.createdAt.getTime() < Date.now() - 3600000) return null;
      const locked = await tx.user.updateMany({ where: {
        id: job.userId, credentialVersion: job.credentialVersion, passwordHash: { not: null }, normalizedEmail: { not: null },
        ...(job.purpose === 'VERIFY_EMAIL' ? { emailVerifiedAt: null } : {}),
      }, data: { mailTokenSequence: { increment: 1 } } });
      if (locked.count !== 1) return null;
      const owned = await tx.accountMailJob.findFirst({ where: { id: job.id, leaseToken, status: 'PROCESSING', leaseExpiresAt: { gt: new Date() } } });
      if (!owned) return null;
      const user = await tx.user.findUniqueOrThrow({ where: { id: job.userId } });
      // A reclaimed crash job replaces its old hash; raw tokens are never persisted.
      await tx.accountEmailToken.deleteMany({ where: { jobId: job.id, deliveredAt: null } });
      const token = await tx.accountEmailToken.create({ data: {
        tokenHash: tokenHash(raw), userId: user.id, jobId: job.id, purpose: job.purpose,
        credentialVersion: user.credentialVersion, sequence: user.mailTokenSequence,
        expiresAt: new Date(Date.now() + (job.purpose === 'VERIFY_EMAIL' ? 24 * 3600000 : 30 * 60000)),
      } });
      return { email: user.email, sequence: token.sequence };
    });
    if (!issued) {
      await prisma.accountMailJob.updateMany({ where: { id: job.id, leaseToken, status: 'PROCESSING' }, data: { status: 'IGNORED', completedAt: new Date() } });
      totals.ignored++; continue;
    }
    const route = job.purpose === AccountEmailPurpose.VERIFY_EMAIL ? '/verify-email' : '/reset-password';
    // Fragment keeps the bearer credential out of HTTP request URLs/access logs.
    const link = `${origin}${route}#token=${raw}`;
    try {
      await delivery.send({ to: issued.email, subject: job.purpose === 'VERIFY_EMAIL' ? 'Verify your email' : 'Reset your password',
        text: `Open this link in the configured application and explicitly confirm the action: ${link}\nIf you did not request this, ignore it.`,
        idempotencyKey: `${job.id}:${leaseToken}` });
      const committed = await prisma.$transaction(async tx => {
        const locked = await tx.user.updateMany({ where: { id: job.userId!, credentialVersion: job.credentialVersion!,
          ...(job.purpose === 'VERIFY_EMAIL' ? { emailVerifiedAt: null } : {}),
        }, data: { mailTokenSequence: { increment: 0 } } });
        const owned = await tx.accountMailJob.updateMany({ where: { id: job.id, leaseToken, status: 'PROCESSING', leaseExpiresAt: { gt: new Date() } }, data: { status: 'SENT', completedAt: new Date(), failureCode: null } });
        if (owned.count !== 1) return false;
        const newer = await tx.accountEmailToken.count({ where: { userId: job.userId!, purpose: job.purpose, sequence: { gt: issued.sequence }, deliveredAt: { not: null }, revokedAt: null } });
        if (locked.count !== 1 || newer > 0) {
          await tx.accountEmailToken.updateMany({ where: { jobId: job.id }, data: { revokedAt: new Date() } }); return true;
        }
        await tx.accountEmailToken.updateMany({ where: { userId: job.userId!, purpose: job.purpose, sequence: { lt: issued.sequence }, revokedAt: null }, data: { revokedAt: new Date() } });
        await tx.accountEmailToken.update({ where: { tokenHash: tokenHash(raw) }, data: { deliveredAt: new Date() } });
        return true;
      });
      if (committed) totals.sent++; else totals.ignored++;
    } catch {
      await prisma.$transaction(async tx => {
        const failed = await tx.accountMailJob.updateMany({ where: { id: job.id, leaseToken, status: 'PROCESSING' }, data: { status: 'FAILED', failureCode: 'EMAIL_DELIVERY_FAILED', completedAt: new Date() } });
        if (failed.count === 1) await tx.accountEmailToken.updateMany({ where: { jobId: job.id }, data: { revokedAt: new Date() } });
      });
      totals.failed++;
    }
  }
  return totals;
}

if (require.main === module) {
  void (async () => {
    (await import('dotenv')).config({ quiet: true });
    const delivery = configuredDelivery();
    let stopping = false;
    process.once('SIGTERM', () => { stopping = true; });
    process.once('SIGINT', () => { stopping = true; });
    do {
      const result = await processMailBatch(delivery);
      console.log(JSON.stringify(result)); // Counts only; never recipients, content or links.
      if (process.argv.includes('--once')) { if (result.failed) process.exitCode = 1; break; }
      if (!stopping) await new Promise(resolve => setTimeout(resolve, 2000));
    } while (!stopping);
  })().catch(() => { console.error('Account mail worker failed; check configuration and private operational diagnostics.'); process.exitCode = 1; })
    .finally(() => prisma.$disconnect());
}
