import { Client } from 'pg';
import { inLocalScope, type LocalInterviewScope } from './local-scope';
import { processInterviewBatch } from './worker';

type Configuration = {
  mode: 'offline' | 'provider'; scope: LocalInterviewScope; origin: string;
  databaseUrl: string; token?: string; maxOperations: number; maxRequests: number;
  accountMaxRequests: number; globalMaxRequests: number; policyExpiresAt: number;
  testToken?: string;
};
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const heartbeatMs = 2000;

function loopbackUrl(raw: string, protocols: string[]) {
  let url: URL;
  try { url = new URL(raw); }
  catch { throw new Error('Invalid local service configuration'); }
  if (!protocols.includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw new Error('Interview processing requires local services');
  return url;
}

export function localWorkerConfiguration(env = process.env): Configuration | null {
  const mode = env.INTERVIEW_LOCAL_MODE ?? 'maintenance';
  if (mode === 'maintenance') return null;
  if (!['offline', 'provider'].includes(mode) || env.NODE_ENV === 'production' ||
      (mode === 'offline' && env.NODE_ENV !== 'test')) throw new Error('Invalid local interview mode');
  const databaseUrl = env.DATABASE_URL ?? '';
  const database = loopbackUrl(databaseUrl, ['postgresql:', 'postgres:']);
  const origin = loopbackUrl(env.AI_SERVICE_URL ?? 'http://127.0.0.1:8000', ['http:']);
  if (origin.href !== origin.origin + '/' || origin.username || origin.password)
    throw new Error('Invalid private AI service origin');
  let testToken: string | undefined;
  if (mode === 'offline') {
    try {
      const isolation = JSON.parse(env.INTERVIEW_TEST_ISOLATION ?? 'null');
      if (database.pathname !== '/interview_test' || Number(database.port) !== isolation?.port ||
          !/^[0-9a-f]{32}$/.test(isolation?.token) || !env.AI_SERVICE_URL ||
          !origin.port || ['80', '8000'].includes(origin.port)) throw new Error();
      testToken = isolation.token;
    } catch { throw new Error('Offline mode requires the disposable fixture environment'); }
  }
  const ownerId = env.INTERVIEW_LOCAL_OWNER_ID ?? '';
  const interviewIds = env.INTERVIEW_LOCAL_INTERVIEW_IDS?.split(',').map(id => id.trim()) ?? [];
  const cutoff = env.INTERVIEW_LOCAL_ADMIT_AFTER;
  const admitAfter = cutoff ? new Date(cutoff) : undefined;
  if (admitAfter && (!cutoff?.endsWith('Z') || !Number.isFinite(admitAfter.getTime())))
    throw new Error('Invalid interview admission date');
  const disposableAdmission = !!testToken && env.INTERVIEW_TEST_ADMIT_ALL === '1' && !ownerId && !interviewIds.length && !!admitAfter;
  if (!disposableAdmission && (!idPattern.test(ownerId) || interviewIds.length > 100 || interviewIds.some(id => !idPattern.test(id)) ||
      (!interviewIds.length && !admitAfter)))
    throw new Error('Set an explicitly authorized interview scope');
  const token = env.INTERVIEW_PROVIDER_TOKEN;
  const maxOperations = Number(env.INTERVIEW_LOCAL_MAX_OPERATIONS ?? 0);
  const maxRequests = Number(env.INTERVIEW_LOCAL_MAX_REQUESTS ?? 0);
  const accountMaxRequests = Number(env.INTERVIEW_LOCAL_ACCOUNT_MAX_REQUESTS ?? 0);
  const globalMaxRequests = Number(env.INTERVIEW_LOCAL_GLOBAL_MAX_REQUESTS ?? 0);
  const expiry = env.INTERVIEW_LOCAL_POLICY_EXPIRES_AT ?? '';
  const policyExpiresAt = Date.parse(expiry);
  if (mode === 'provider' && (!token || !/^[\x21-\x7e]{24,200}$/.test(token) || ![maxOperations, maxRequests]
    .every(n => Number.isInteger(n) && n > 0 && n <= 120) ||
    ![accountMaxRequests, globalMaxRequests].every(n => Number.isInteger(n) && n > 0 && n <= 10000) ||
    accountMaxRequests < maxRequests || globalMaxRequests < accountMaxRequests ||
    !expiry.endsWith('Z') || !Number.isFinite(policyExpiresAt) || policyExpiresAt <= Date.now()))
    throw new Error('Set an unexpired operator policy with explicit session, account and installation caps');
  const scope = disposableAdmission ? { disposableAdmitAfter: admitAfter! } : { ownerId, interviewIds, admitAfter };
  return { mode: mode as Configuration['mode'], scope,
    origin: origin.origin, databaseUrl, ...(mode === 'provider' ? { token } : { testToken }), maxOperations, maxRequests,
    accountMaxRequests, globalMaxRequests, policyExpiresAt };
}

export class LocalInterviewWorker {
  private connection?: Client;
  private heartbeatAt = 0;
  private providerAt = 0;
  private lastPollAt = 0;
  private status = 'starting';
  private stopped = true;
  private wakePending = false;
  private heartbeatTimer?: NodeJS.Timeout;
  private workTimer?: NodeJS.Timeout;
  private checking?: Promise<void>;
  private running?: Promise<void>;

  constructor(private readonly config: Configuration | null) {}

  private healthy() {
    return !this.stopped && !!this.connection && Date.now() - this.heartbeatAt < heartbeatMs * 3;
  }

  private providerReady() {
    const now = Date.now();
    return !!this.config && now - this.providerAt < heartbeatMs * 3 &&
      (this.config.mode === 'offline' || now < this.config.policyExpiresAt);
  }

  diagnostics() {
    const ready = !!this.config && this.providerReady();
    const healthy = this.healthy() && this.status === 'healthy';
    return { mode: this.config?.mode ?? 'maintenance', status: this.config ? healthy && !ready ? 'provider_unavailable' : this.status : 'disabled',
      healthy: healthy && ready, heartbeatAt: this.heartbeatAt ? new Date(this.heartbeatAt).toISOString() : null,
      lastPollAt: this.lastPollAt ? new Date(this.lastPollAt).toISOString() : null,
      providerReady: ready };
  }

  availability(session: { id: string; userId: string; admittedAt?: Date }) {
    if (!this.config || !inLocalScope(this.config.scope, session)) return 'disabled';
    return this.healthy() && this.status === 'healthy' && this.providerReady() ? 'available' : 'unavailable';
  }

  start() {
    if (!this.config || !this.stopped) return;
    this.stopped = false;
    const check = () => {
      if (this.stopped || this.checking) return;
      this.checking = this.heartbeat().finally(() => { this.checking = undefined; });
    };
    this.heartbeatTimer = setInterval(check, heartbeatMs);
    check();
  }

  private async heartbeat() {
    const connection = this.connection ?? new Client({ connectionString: this.config!.databaseUrl,
      connectionTimeoutMillis: heartbeatMs, query_timeout: heartbeatMs });
    try {
      if (!this.connection) {
        connection.on('error', () => this.disconnect(connection));
        connection.on('end', () => this.disconnect(connection));
        await connection.connect();
        if (this.config!.testToken) {
          const { rows } = await connection.query("SELECT current_setting('interview_test.token',true) AS token");
          if (rows[0]?.token !== this.config!.testToken) throw new Error('Disposable database identity mismatch');
        }
        // One supervised local runner per database, independent of HTTP instance count.
        const { rows } = await connection.query('SELECT pg_try_advisory_lock(190411021, 1) AS locked');
        if (!rows[0]?.locked || this.stopped) {
          if (!this.stopped) this.status = 'another_worker';
          await connection.end();
          return;
        }
        this.connection = connection;
        this.status = 'healthy';
      } else {
        await connection.query('SELECT 1');
      }
      if (this.connection !== connection || this.stopped) return;
      this.heartbeatAt = Date.now();
      const admission = this.config!.mode === 'provider';
      const response = await fetch(this.config!.origin + (admission ? '/health/interview-provider' : '/health'), {
        headers: admission ? { 'X-Aperture-Interview-Token': this.config!.token! } : {},
        signal: AbortSignal.timeout(1200), redirect: 'error',
      }).catch(() => null);
      this.providerAt = response?.ok ? Date.now() : 0;
      await response?.body?.cancel();
      if (!this.workTimer && !this.running) this.wake();
    } catch {
      this.status = 'unavailable';
      this.disconnect(connection);
      await connection.end().catch(() => {});
    }
  }

  private disconnect(connection: Client) {
    if (this.connection !== connection) return;
    this.connection = undefined;
    this.heartbeatAt = 0;
    if (!this.stopped) this.status = 'unavailable';
    void connection.end().catch(() => {});
  }

  wake() {
    if (!this.config || !this.healthy()) return;
    if (this.running) { this.wakePending = true; return; }
    clearTimeout(this.workTimer);
    this.workTimer = undefined;
    this.run();
  }

  private run() {
    if (!this.config || !this.healthy() || this.running) return;
    const leader = this.connection;
    const leaderActive = () => this.connection === leader && this.healthy();
    const canDispatch = () => leaderActive() && this.providerReady();
    this.wakePending = false;
    this.lastPollAt = Date.now();
    this.running = processInterviewBatch(6, { ...this.config, canDispatch }, leaderActive)
      .then(() => { if (leaderActive()) this.status = 'healthy'; })
      .catch(() => { if (leaderActive()) this.status = 'unavailable'; })
      .finally(() => {
        this.running = undefined;
        if (!this.healthy()) return;
        this.workTimer = setTimeout(() => { this.workTimer = undefined; this.run(); }, this.wakePending ? 0 : 650);
      });
  }

  async stop() {
    this.stopped = true;
    this.status = 'stopped';
    this.providerAt = 0;
    clearInterval(this.heartbeatTimer);
    clearTimeout(this.workTimer);
    this.workTimer = undefined;
    await this.checking;
    await this.running;
    if (this.connection) {
      const connection = this.connection;
      this.connection = undefined;
      await connection.end().catch(() => {});
    }
  }
}
