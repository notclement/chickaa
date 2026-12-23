import { Hono } from 'hono';
import { setCookie, getCookie, deleteCookie } from 'hono/cookie';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { schema } from '@chickaa/db';
import { randomToken, sha256, verifySecret } from '../auth/crypto.ts';
import { startSession } from '../auth/session.ts';
import { requestOrigin } from '../config.ts';
import { body, forbidden, notFound } from '../lib/http.ts';
import { rateLimit } from '../lib/rateLimit.ts';
import type { Env } from '../lib/types.ts';

const providers = {
  google: {
    issuer: 'https://accounts.google.com',
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    jwks: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
  },
  apple: {
    issuer: 'https://appleid.apple.com',
    auth: 'https://appleid.apple.com/auth/authorize',
    token: 'https://appleid.apple.com/auth/token',
    jwks: createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys')),
  },
};
function provider(name: string) {
  if (name !== 'google' && name !== 'apple') throw notFound();
  const client = process.env[name.toUpperCase() + '_CLIENT_ID'],
    secret = process.env[name.toUpperCase() + '_CLIENT_SECRET'];
  if (!client || !secret) throw notFound('Provider not configured');
  return { ...providers[name], client, secret };
}
const { linkedLogins: l, users } = schema;
export const identity = new Hono<Env>();
identity.get('/', async (c) => {
  const linked = c.var.user ? await c.var.db.select({ provider: l.provider }).from(l).where(eq(l.userId, c.var.user.id)) : [];
  return c.json({
    enabled: Object.keys(providers).filter((n) => {
      try {
        return !!provider(n);
      } catch {
        return false;
      }
    }),
    linked: linked.map((x) => x.provider),
  });
});
const cookie = '__Host-chickaa_identity';
const attrs = { httpOnly: true, sameSite: 'Lax' as const, secure: true, path: '/' };
identity.post('/:name/start', async (c) => {
  const name = c.req.param('name'),
    p = provider(name),
    uid = c.var.user?.id;
  const origin = requestOrigin(c.var.config.publicOrigin, c.req.header('host'));
  const input = await body(c, z.object({ password: z.string().max(256).optional(), unlink: z.boolean().optional() }));
  if (uid) {
    await rateLimit(c.var.db, 'link:' + uid, 6, 900);
    const [user] = await c.var.db.select().from(users).where(eq(users.id, uid));
    if (!input.password || !user || !(await verifySecret(input.password, user.passwordHash)))
      throw forbidden('Confirm your current password.');
    if (input.unlink) {
      await c.var.db.delete(l).where(and(eq(l.userId, uid), eq(l.provider, name)));
      return c.json({ url: '/account' });
    }
  }
  const state = randomToken(),
    nonce = randomToken();
  // Browser-bound, single callback. Linking also requires the same authenticated session.
  setCookie(c, cookie, [name, sha256(state), nonce, c.var.sessionId ?? 'login'].join('.'), { ...attrs, maxAge: 600 });
  const params = new URLSearchParams({
    client_id: p.client,
    redirect_uri: origin + '/api/v1/identity/' + name + '/callback',
    state,
    nonce,
    response_type: 'code',
    scope: 'openid',
    response_mode: 'query',
  });
  if (name === 'apple') params.delete('scope');
  return c.json({ url: p.auth + '?' + params });
});
identity.get('/:name/callback', async (c) => {
  const name = c.req.param('name'),
    p = provider(name);
  const [bound, state, nonce, session] = (getCookie(c, cookie) ?? '').split('.');
  deleteCookie(c, cookie, attrs);
  const origin = requestOrigin(c.var.config.publicOrigin, c.req.header('host'));
  const code = c.req.query('code');
  const fail = () => c.redirect((c.var.user ? '/account' : '/login') + '?providerError=1');
  if (
    bound !== name ||
    state !== sha256(c.req.query('state') ?? '') ||
    !nonce ||
    session !== (c.var.sessionId ?? 'login') ||
    !code
  )
    return fail();
  try {
    const res = await fetch(p.token, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: p.client,
        client_secret: p.secret,
        redirect_uri: origin + '/api/v1/identity/' + name + '/callback',
      }),
    });
    if (!res.ok) return fail();
    const tokens = (await res.json()) as { id_token: string };
    const { payload } = await jwtVerify(tokens.id_token, p.jwks, {
      issuer: p.issuer,
      audience: p.client,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'sub', 'iat', 'nonce'],
    });
    if (!payload.sub || payload.nonce !== nonce) return fail();
    if (c.var.user) {
      if (c.var.user.disabled) return fail();
      await c.var.db.insert(l).values({ provider: name, subject: payload.sub, userId: c.var.user.id });
      return c.redirect('/account');
    }
    const [link] = await c.var.db
      .select()
      .from(l)
      .where(and(eq(l.provider, name), eq(l.subject, payload.sub)));
    if (!link) return fail();
    await startSession(c, link.userId);
    return c.redirect('/');
  } catch {
    return fail();
  }
});
