import { ACCOUNT_DISABLED_MESSAGE, RECEIPT_MAX_BYTES } from '@chickaa/contracts';
import type { HealthResponse } from '@chickaa/contracts';
import type { Db } from '@chickaa/db';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { etag } from 'hono/etag';
import { loadSession } from './auth/session.ts';
import type { Config } from './config.ts';
import { errorResponse, HttpError } from './lib/http.ts';
import { setRateLimitScale } from './lib/rateLimit.ts';
import type { Env } from './lib/types.ts';
import { csrfGuard, securityHeaders } from './middleware/security.ts';
import { frankfurter, type FxProvider } from './fx/provider.ts';
import { scans } from './routes/scans.ts';
import { cloud } from './routes/cloud.ts';
import { identity } from './routes/identity.ts';
import { options } from './routes/options.ts';
import { boardRoutes } from './routes/board.ts';
import { authRoutes } from './routes/auth.ts';
import { avatarRoutes, myAvatarRoutes } from './routes/avatars.ts';
import { expenseRoutes, tripExpenseRoutes } from './routes/expenses.ts';
import { supporterRoutes } from './routes/supporter.ts';
import { adminRoutes } from './routes/admin.ts';
import { settlementRoutes, transferRoutes } from './routes/settlement.ts';
import { inviteRoutes } from './routes/invites.ts';
import { invitationRoutes, tripRoutes } from './routes/trips.ts';
import { serveWeb } from './static.ts';

export interface AppDeps {
  config: Config;
  /** null = no DATABASE_URL (only health/ping and static files work). */
  db: Db | null;
  /** Returns true if the database answers. */
  pingDb: () => Promise<boolean>;
  /** Exchange-rate source (tests pass a fake). */
  fx?: FxProvider;
}

export function createApp({ config, db, pingDb, fx = frankfurter() }: AppDeps) {
  setRateLimitScale(config.rateLimitScale);
  const app = new Hono<Env>();
  app.use('*', securityHeaders({ hsts: config.nodeEnv === 'production' }));

  const api = new Hono<Env>();
  api.use('*', async (c, next) => {
    c.set('config', config);
    c.set('fx', fx);
    await next();
    // User data never lands in shared HTTP caches (routes may opt into private caching, e.g. avatars).
    if (!c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', 'no-store');
  });
  api.use('*', csrfGuard(config.publicOrigin));
  // Big JSON (e.g. 300 expenses ≈ 300 KB) shrinks ~10× on the wire (test report O6).
  api.use('*', compress({ threshold: 2048 }));
  // Unchanged GET responses come back as an empty "304 Not Modified" when the phone sends the
  // tag of the copy it already has (it keeps its own per-user copy; nothing goes in the HTTP
  // cache). Registered after compress so the tag is of the uncompressed body.
  api.use('*', etag());
  // No legitimate request is bigger than this (profile photos ≤ 24 KB); receipt photos (≤ 300 KB)
  // get their own, larger limit. Sizes are checked again in the routes.
  const tooLarge = (c: Context) =>
    c.json({ error: { code: 'TOO_LARGE', message: 'Request too large' } }, 413, { Connection: 'close' });
  api.use('/cloud', bodyLimit({ maxSize: 512 * 1024, onError: tooLarge }));
  const smallBodies = bodyLimit({ maxSize: 64 * 1024, onError: tooLarge }); // close: an unread body corrupts the next request (B6)
  const receiptBodies = bodyLimit({ maxSize: RECEIPT_MAX_BYTES + 1024, onError: tooLarge });
  api.use('*', (c, next) =>
    c.req.path === '/api/v1/cloud'
      ? next()
      : c.req.method === 'POST' && c.req.path.startsWith('/api/v1/scans/trip/')
        ? receiptBodies(c, next)
        : (c.req.method === 'PUT' &&
            /^\/api\/v1\/(?:expenses\/[^/]+\/receipt(?:\/[2-5])?|settlements\/[^/]+\/proof|trips\/[^/]+\/cover)$/.test(c.req.path)
            ? receiptBodies
            : smallBodies)(c, next),
  );

  /** Keep-alive target for uptime pingers: never touches the database, so Neon can still sleep. */
  api.get('/ping', (c) => c.text('pong'));

  /** Full health check: also wakes the database. The app calls this when it opens. */
  api.get('/health', async (c) => {
    const dbOk = await pingDb().catch(() => false);
    const res: HealthResponse = {
      status: 'ok',
      version: config.appVersion,
      db: dbOk ? 'ok' : 'unavailable',
      time: new Date().toISOString(),
    };
    return c.json(res);
  });

  api.use('*', async (c, next) => {
    if (!db) throw new HttpError(503, 'UNAVAILABLE', 'The database isn’t configured');
    c.set('db', db);
    await next();
  });
  api.use('*', loadSession);
  // Disabled accounts are read-only: every change is refused (they can still look, and log out).
  api.use('*', async (c, next) => {
    const readOnly = ['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) || c.req.path.endsWith('/auth/logout');
    if (c.var.user?.disabled && !readOnly) throw new HttpError(403, 'ACCOUNT_DISABLED', ACCOUNT_DISABLED_MESSAGE);
    await next();
  });

  api.route('/scans', scans);
  api.route('/cloud', cloud);
  api.route('/identity', identity);
  api.route('/options', options);
  api.route('/auth/me/avatar', myAvatarRoutes);
  api.route('/auth', authRoutes);
  api.route('/users', avatarRoutes);
  api.route('/trips', tripRoutes);
  api.route('/trips', boardRoutes);
  api.route('/trips', tripExpenseRoutes);
  api.route('/trips', settlementRoutes);
  api.route('/expenses', expenseRoutes);
  api.route('/settlements', transferRoutes);
  api.route('/admin', adminRoutes);
  api.route('/supporter', supporterRoutes);
  api.route('/invitations', invitationRoutes);
  api.route('/invites', inviteRoutes);

  api.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'No such endpoint' } }, 404));
  api.onError(errorResponse);

  app.route('/api/v1', api);
  app.all('/api/*', (c) => c.json({ error: { code: 'NOT_FOUND', message: 'No such endpoint' } }, 404));

  serveWeb(app as unknown as Hono, config.webDist);
  return app;
}
