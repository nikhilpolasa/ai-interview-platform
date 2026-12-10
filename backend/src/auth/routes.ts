import { randomBytes } from 'node:crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { hashPassword, verifyPassword, validPassword } from './passwords';
import { AuthConfig, authContext, cookieOptions, csrfFor, csrfProtection, readToken, requireAuth, tokenHash } from './security';
import { createRecoveryRouter } from './recovery';

const TTL_MS = 8 * 60 * 60 * 1000;
const publicUser = { id: true, email: true, name: true, emailVerifiedAt: true, emailVerificationRequired: true } as const;

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(email)) return null;
  return email;
}

function limiter() {
  const buckets = new Map<string, { count: number; reset: number }>();
  return (key: string, limit: number): boolean => {
    const now = Date.now();
    for (const [id, bucket] of buckets) if (bucket.reset <= now) buckets.delete(id);
    let bucket = buckets.get(key);
    if (!bucket) {
      if (buckets.size >= 10000) return false;
      bucket = { count: 0, reset: now + 15 * 60 * 1000 };
      buckets.set(key, bucket);
    }
    return ++bucket.count <= limit;
  };
}

export function createAuthRouter(config: AuthConfig) {
  const router = Router();
  const consume = limiter();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use(['/register', '/login'], (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'POST') { next(); return; }
    // Do not trust X-Forwarded-For. Edge/distributed limits are an additional deployment requirement.
    const operation = req.baseUrl.toLowerCase().replace(/\/$/, '').endsWith('/register') ? 'register' : 'login';
    const ipAllowed = consume(`${operation}:ip:${req.socket.remoteAddress ?? 'unknown'}`, 20);
    const email = normalizeEmail(req.body?.email);
    const accountAllowed = !email || consume(`${operation}:account:${tokenHash(email)}`, 10);
    if (!ipAllowed || !accountAllowed) {
      res.set('Retry-After', '900').status(429).json({ message: 'Too many authentication attempts; try later' }); return;
    }
    next();
  });

  async function installSession(tx: Prisma.TransactionClient, req: Request, userId: string, raw: string) {
    const old = readToken(req, config);
    if (old) await tx.authSession.updateMany({ where: { tokenHash: tokenHash(old), revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.authSession.create({ data: { tokenHash: tokenHash(raw), userId, expiresAt: new Date(Date.now() + TTL_MS) } });
  }
  function respond(res: Response, raw: string, user: object, status: number) {
    res.cookie(config.cookieName, raw, { ...cookieOptions(config), maxAge: TTL_MS });
    res.status(status).json({ user, csrfToken: csrfFor(raw), ...(status === 201 ? {
      verificationDelivery: 'QUEUED', message: 'Account created; verification mail queued for processing. Delivery is not yet confirmed.',
    } : {}) });
  }

  router.post('/register', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    const name = req.body?.name;
    if (!email || !validPassword(password) || (name !== undefined && (typeof name !== 'string' || name.trim().length > 120))) {
      res.status(400).json({ message: 'Valid email, password (12–128 characters), and optional name (up to 120 characters) required' }); return;
    }
    const passwordHash = await hashPassword(password);
    // Never claim a legacy account, including one with different email casing.
    const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } });
    if (existing) { res.status(409).json({ message: 'Account cannot be created with these details' }); return; }
    const raw = randomBytes(32).toString('base64url');
    try {
      const user = await prisma.$transaction(async tx => {
        const user = await tx.user.create({ data: { email, normalizedEmail: email, passwordHash, name: name?.trim() || null, emailVerificationRequired: true }, select: publicUser });
        await installSession(tx, req, user.id, raw);
        await tx.accountMailJob.create({ data: { userId: user.id, purpose: 'VERIFY_EMAIL', credentialVersion: 0 } });
        await tx.$executeRaw`INSERT INTO "PreparationPreference" ("ownerId", "onboardingPending") VALUES (${user.id}, true)`;
        return user;
      });
      respond(res, raw, user, 201);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        res.status(409).json({ message: 'Account cannot be created with these details' }); return;
      }
      throw error;
    }
  });

  router.post('/login', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    if (!email || !validPassword(password)) { res.status(400).json({ message: 'Valid email and password required' }); return; }
    const found = await prisma.user.findUnique({ where: { normalizedEmail: email }, select: { ...publicUser, passwordHash: true, credentialVersion: true } });
    if (!await verifyPassword(password, found?.passwordHash ?? null) || !found) {
      res.status(401).json({ message: 'Invalid email or password' }); return;
    }
    const raw = randomBytes(32).toString('base64url');
    const { passwordHash: _passwordHash, credentialVersion: _credentialVersion, ...user } = found;
    const installed = await prisma.$transaction(async tx => {
      const active = await tx.user.updateMany({ where: { id: found.id, passwordHash: found.passwordHash, credentialVersion: found.credentialVersion }, data: { credentialVersion: { increment: 0 } } });
      if (active.count !== 1) return false;
      await installSession(tx, req, user.id, raw);
      return true;
    });
    if (!installed) { res.status(401).json({ message: 'Invalid email or password' }); return; }
    respond(res, raw, user, 200);
  });

  router.get('/me', requireAuth(config), async (_req, res) => {
    const user = await prisma.user.findUnique({ where: { id: authContext(res).userId }, select: publicUser });
    res.json({ user, csrfToken: authContext(res).csrfToken });
  });
  router.post('/logout', requireAuth(config), csrfProtection, async (_req, res) => {
    const auth = authContext(res);
    await prisma.authSession.updateMany({ where: { tokenHash: auth.tokenHash, userId: auth.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    res.clearCookie(config.cookieName, cookieOptions(config));
    res.status(200).json({ message: 'Logged out' });
  });
  router.use(createRecoveryRouter(config, consume, normalizeEmail));
  return router;
}
