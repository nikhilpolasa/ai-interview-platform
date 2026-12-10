import { Router } from 'express';
import { AccountEmailPurpose } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuthConfig, authContext, csrfProtection, requireAuth, tokenHash } from './security';
import { hashPassword, validPassword } from './passwords';

const accepted = { message: 'Request accepted for processing if eligible. This is not confirmation of email delivery.' };
const invalid = { message: 'Invalid or expired link' };
function strictBody(body: unknown, keys: string[]): body is Record<string, unknown> {
  return Boolean(body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).every(key => keys.includes(key)));
}
export function validEmailToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value) && Buffer.from(value, 'base64url').toString('base64url') === value;
}

export function createRecoveryRouter(config: AuthConfig, consume: (key: string, limit: number) => boolean, normalizeEmail: (value: unknown) => string | null) {
  const router = Router();
  router.use(['/email-verification/resend', '/email-verification/confirm', '/password-reset/request', '/password-reset/confirm', '/legacy-recovery/request'], (req, res, next) => {
    if (req.method !== 'POST') { next(); return; }
    const operation = req.baseUrl.toLowerCase().replace(/^\/api(?=\/)/, '').replace(/\/$/, '');
    const ip = consume(`${operation}:ip:${req.socket.remoteAddress ?? 'unknown'}`, 20);
    const email = normalizeEmail(req.body?.email);
    const token = validEmailToken(req.body?.token) ? req.body.token : null;
    const subject = email ?? token;
    const subjectAllowed = !subject || consume(`${operation}:subject:${tokenHash(subject)}`, 10);
    if (!ip || !subjectAllowed) { res.set('Retry-After', '900').status(429).json({ message: 'Too many recovery attempts; try later' }); return; }
    next();
  });

  router.post('/email-verification/resend', requireAuth(config), csrfProtection, async (req, res) => {
    if (!strictBody(req.body, [])) { res.status(400).json({ message: 'No account selector is permitted' }); return; }
    const userId = authContext(res).userId;
    if (!consume(`verification-resend:user:${userId}`, 5)) { res.set('Retry-After', '900').status(429).json({ message: 'Too many recovery attempts; try later' }); return; }
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await prisma.accountMailJob.create({ data: {
      purpose: 'VERIFY_EMAIL', userId: user.emailVerifiedAt === null ? user.id : null, credentialVersion: user.credentialVersion,
    } });
    res.status(202).json(accepted);
  });

  router.get('/email/status', requireAuth(config), async (_req, res) => {
    const job = await prisma.accountMailJob.findFirst({ where: { userId: authContext(res).userId, purpose: 'VERIFY_EMAIL' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { status: true, failureCode: true, createdAt: true, completedAt: true } });
    res.json({ delivery: job, note: 'SENT means gateway acceptance, not inbox delivery.' });
  });

  router.post('/password-reset/request', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    if (!strictBody(req.body, ['email']) || !email) { res.status(400).json({ message: 'Valid email required' }); return; }
    const user = await prisma.user.findUnique({ where: { normalizedEmail: email }, select: { id: true, passwordHash: true, credentialVersion: true } });
    // Unknown and legacy identities get indistinguishable queue acknowledgments.
    await prisma.accountMailJob.create({ data: { purpose: 'RESET_PASSWORD', userId: user?.passwordHash ? user.id : null, credentialVersion: user?.credentialVersion ?? null } });
    res.status(202).json(accepted);
  });

  router.post('/legacy-recovery/request', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    if (!strictBody(req.body, ['email']) || !email) { res.status(400).json({ message: 'Valid email required' }); return; }
    await prisma.legacyRecoveryReview.create({ data: { emailHash: tokenHash(email) } });
    res.status(202).json({ message: 'Request recorded for restricted manual identity review. No credentials or recovery link have been issued.' });
  });

  for (const purpose of ['VERIFY_EMAIL', 'RESET_PASSWORD'] as const) {
    router.post(purpose === 'VERIFY_EMAIL' ? '/email-verification/confirm' : '/password-reset/confirm', async (req, res) => {
      const keys = purpose === 'VERIFY_EMAIL' ? ['token'] : ['token', 'password'];
      if (!strictBody(req.body, keys) || !validEmailToken(req.body.token)) { res.status(400).json(invalid); return; }
      if (purpose === 'RESET_PASSWORD' && !validPassword(req.body.password)) { res.status(400).json({ message: 'Password must contain 12–128 characters' }); return; }
      const digest = tokenHash(req.body.token);
      const candidate = await prisma.accountEmailToken.findFirst({ where: { tokenHash: digest, purpose, deliveredAt: { not: null }, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } });
      if (!candidate) { res.status(400).json(invalid); return; }
      const passwordHash = purpose === 'RESET_PASSWORD' ? await hashPassword(req.body.password as string) : null;
      const redeemed = await prisma.$transaction(async tx => {
        // User lock serializes all token redemptions, delivery completion and login.
        const locked = await tx.user.updateMany({ where: {
          id: candidate.userId, credentialVersion: candidate.credentialVersion,
          passwordHash: { not: null }, normalizedEmail: { not: null },
          ...(purpose === 'VERIFY_EMAIL' ? { emailVerifiedAt: null } : {}),
        }, data: { mailTokenSequence: { increment: 0 } } });
        if (locked.count !== 1) return false;
        const used = await tx.accountEmailToken.updateMany({ where: { tokenHash: digest, purpose,
          deliveredAt: { not: null }, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
        if (used.count !== 1) return false;
        const user = await tx.user.findUniqueOrThrow({ where: { id: candidate.userId } });
        if (purpose === 'RESET_PASSWORD') {
          await tx.user.update({ where: { id: user.id }, data: { passwordHash: passwordHash!, credentialVersion: { increment: 1 }, emailVerifiedAt: user.emailVerifiedAt ?? new Date() } });
          await tx.authSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
          await tx.accountEmailToken.updateMany({ where: { userId: user.id, revokedAt: null, tokenHash: { not: digest } }, data: { revokedAt: new Date() } });
        } else {
          await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
          await tx.accountEmailToken.updateMany({ where: { userId: user.id, purpose, revokedAt: null, tokenHash: { not: digest } }, data: { revokedAt: new Date() } });
        }
        return true;
      });
      if (!redeemed) { res.status(400).json(invalid); return; }
      res.json({ message: purpose === AccountEmailPurpose.VERIFY_EMAIL ? 'Email verified' : 'Password updated. All account sessions revoked; sign in again.' });
    });
  }
  return router;
}
