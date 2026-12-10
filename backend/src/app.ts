import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { prisma } from './lib/prisma';
import { interviewRouter } from './routes/interviews';
import { authConfig, csrfProtection, originProtection, requireAuth, requireVerifiedEmail } from './auth/security';
import { createAuthRouter } from './auth/routes';
import { PasswordCapacityError } from './auth/passwords';
import { emailLinkOrigin } from './mail/delivery';
import { accountLinkPages } from './auth/link-pages';
import { interviewWorkflowRouter } from './interviews/routes';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { preparationRouter } from './preparation/routes';
import { VoiceGateway } from './voice/gateway';
import { WorkflowError } from './interviews/contracts';

export function createApp(voice = new VoiceGateway()) {
  const app = express();

  const config = authConfig();
  if (!config.origins.has(emailLinkOrigin())) throw new Error('PUBLIC_APP_ORIGIN must also be an allowed APP_ORIGINS entry');
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Permissions-Policy','microphone=(self)');
    if (config.production) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  });
  app.use(originProtection(config));
  app.use(cors({ origin: (origin, callback) => callback(null, origin && config.origins.has(origin) ? origin : false), credentials: true }));
  const standardJson=express.json({limit:'128kb'}),preparationJson=express.json({limit:'512kb'});
  app.use((req,res,next)=>/^\/api\/preparation(?:\/|$)/i.test(req.path)?preparationJson(req,res,next):standardJson(req,res,next));
  app.use(accountLinkPages());
  const api = express.Router();
  api.use('/auth', createAuthRouter(config));
  api.post('/interviews/:id/voice-sessions', requireAuth(config), csrfProtection, requireVerifiedEmail, async(req,res,next)=>{
    try{await voice.grant(req,res);}catch(error){if(error instanceof WorkflowError)res.status(error.status).json({message:error.message});else next(error);}
  });
  app.locals.voice=voice;
  api.delete('/interviews/:id/voice-drafts/:eventId',requireAuth(config),csrfProtection,requireVerifiedEmail,async(req,res,next)=>{
    try{await voice.redactDraft(req,res);}catch(error){if(error instanceof WorkflowError)res.status(error.status).json({message:error.message});else next(error);}
  });
  api.use('/interviews', requireAuth(config), csrfProtection, requireVerifiedEmail, interviewWorkflowRouter, interviewRouter);
  // /preparation is a browser route. Its new API lives only under /api.
  app.use('/api/preparation', requireAuth(config), csrfProtection, requireVerifiedEmail, preparationRouter);
  // Both prefixes share the exact router and limiter state; old clients remain supported.
  app.use('/api', api);
  app.use(api);


  app.get('/health', async (_req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    try {
      // Public readiness reveals no user counts, credentials or DB error details.
      await prisma.$queryRaw`SELECT 1`;

      res.status(200).json({
        status: 'success',
        message: 'Manager Service & Database are healthy',
        database: 'Connected',
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: 'error',
        message: 'Database connection failed',
      });
    }
  });
  app.get('/health/interview-worker', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const health = req.app.locals.interviewWorker?.diagnostics() ?? { mode: 'maintenance', status: 'disabled', healthy: false };
    res.status(health.mode !== 'maintenance' && !health.healthy ? 503 : 200).json(health);
  });

  app.use('/api', (_req, res) => { res.status(404).json({ message: 'API route not found' }); });
  const webRoot = path.resolve(__dirname, '../../frontend/dist');
  if (existsSync(path.join(webRoot, 'index.html'))) {
    app.get('/index.html', (_req, res) => { res.redirect(302, '/'); });
    app.use(express.static(webRoot, { index: false, dotfiles: 'deny', maxAge: '1h' }));
    app.get(/^(?!\/(?:api|auth|interviews|health|assets)(?:\/|$)).*/, (_req, res) => {
      res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'" });
      res.sendFile(path.join(webRoot, 'index.html'));
    });
  }
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof PasswordCapacityError) {
      res.set('Retry-After', '5').status(503).json({ message: 'Authentication temporarily busy' }); return;
    }
    const status = (error as { status?: number })?.status;
    if (status === 400 || status === 413) { res.status(status).json({ message: status === 413 ? 'Request too large' : 'Invalid JSON request' }); return; }
    res.status(503).json({ message: 'Service temporarily unavailable' });
  });

  return app;
}
