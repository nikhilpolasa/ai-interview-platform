import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';

export interface AuthConfig { production: boolean; origins: Set<string>; cookieName: string }
export interface AuthContext { userId: string; tokenHash: string; csrfToken: string }

export function authConfig(): AuthConfig {
  const production = process.env.NODE_ENV === 'production';
  const configured = process.env.APP_ORIGINS;
  if (production && !configured) throw new Error('APP_ORIGINS is required in production');
  const origins = new Set((configured ?? 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:5000,http://127.0.0.1:5000').split(',').map(s => s.trim()));
  for (const origin of origins) {
    let url: URL;
    try { url = new URL(origin); } catch { throw new Error('Invalid APP_ORIGINS'); }
    if (url.origin !== origin || url.username || url.password || !['http:', 'https:'].includes(url.protocol) ||
        (production && url.protocol !== 'https:')) throw new Error('APP_ORIGINS must contain exact allowed origins (HTTPS in production)');
  }
  return { production, origins, cookieName: production ? '__Host-interview_session' : 'interview_session' };
}

export const tokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');
export const csrfFor = (token: string): string => createHmac('sha256', token).update('interview-csrf-v1').digest('base64url');
export const authContext = (res: Response): AuthContext => res.locals.auth as AuthContext;

export function readToken(req: Request, config: AuthConfig): string | null {
  const cookies = req.headers.cookie;
  if (!cookies || cookies.length > 8192) return null;
  const matches = cookies.split(';').map(value => value.trim()).filter(value => value.startsWith(config.cookieName + '='));
  if (matches.length !== 1) return null;
  const token = matches[0]!.slice(config.cookieName.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

export function cookieOptions(config: AuthConfig) {
  return { httpOnly: true, secure: config.production, sameSite: 'lax' as const, path: '/' };
}

export function originProtection(config: AuthConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.get('Origin');
    if (origin && !config.origins.has(origin)) { res.status(403).json({ message: 'Origin not allowed' }); return; }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (!origin || !config.origins.has(origin) || req.get('Sec-Fetch-Site') === 'cross-site') {
        res.status(403).json({ message: 'Trusted Origin required' }); return;
      }
      const pdfUpload = req.method === 'POST' && /^\/(?:api\/)?preparation\/resumes\/?$/i.test(req.path) && req.is('application/pdf');
      if (!req.is('application/json') && !pdfUpload) { res.status(415).json({ message: 'application/json required except PDF upload' }); return; }
    }
    next();
  };
}

export function requireAuth(config: AuthConfig) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    res.set('Cache-Control', 'no-store');
    const token = readToken(req, config);
    const session = token ? await prisma.authSession.findFirst({
      where: { tokenHash: tokenHash(token), revokedAt: null, expiresAt: { gt: new Date() }, user: { passwordHash: { not: null } } },
      select: { userId: true, tokenHash: true },
    }) : null;
    if (!session || !token) { res.status(401).json({ message: 'Authentication required' }); return; }
    res.locals.auth = { userId: session.userId, tokenHash: session.tokenHash, csrfToken: csrfFor(token) } satisfies AuthContext;
    next();
  };
}

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) { next(); return; }
  const actual = req.get('X-CSRF-Token') ?? '';
  const expected = authContext(res).csrfToken;
  if (!/^[A-Za-z0-9_-]{43}$/.test(actual) || !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) {
    res.status(403).json({ message: 'Invalid CSRF token' }); return;
  }
  next();
}

export async function requireVerifiedEmail(_req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: authContext(res).userId }, select: { emailVerificationRequired: true, emailVerifiedAt: true } });
  if (!user || (user.emailVerificationRequired && !user.emailVerifiedAt)) { res.status(403).json({ message: 'Email verification required' }); return; }
  next();
}
