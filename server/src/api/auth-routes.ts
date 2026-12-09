import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { EnvConfig } from '../config/env.js';
import {
  SESSION_COOKIE_NAME,
  createWebSession,
  resolveRequestAuth,
  revokeWebSession,
  verifyOwnerPassword,
} from './auth.js';

const LoginSchema = z.object({
  password: z.string().min(1),
});

export function registerAuthRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  env: EnvConfig
): void {
  app.post('/api/v1/auth/login', async (req, reply) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'ERR_INVALID_PAYLOAD', message: 'Thiếu mật khẩu đăng nhập.' },
      });
    }
    if (!verifyOwnerPassword(parsed.data.password, env.ownerPassword)) {
      return reply.code(401).send({
        error: { code: 'ERR_UNAUTHORIZED', message: 'Mật khẩu không đúng.' },
      });
    }
    const now = Date.now();
    const { sessionToken, expiresAtUtcMs } = createWebSession(
      db,
      'default',
      now,
      req.headers['user-agent']
    );

    reply.setCookie(SESSION_COOKIE_NAME, sessionToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: env.cookieSecure,
      expires: new Date(expiresAtUtcMs),
    });

    return { ok: true, principal: { kind: 'OWNER_WEB', deviceType: 'WEB' } };
  });

  app.post('/api/v1/auth/logout', async (req, reply) => {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (token) {
      revokeWebSession(db, token, Date.now());
    }
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return { ok: true };
  });

  app.get('/api/v1/auth/me', async (req, reply) => {
    const principal = resolveRequestAuth(req, db, Date.now());
    if (!principal) {
      return reply.code(401).send({
        error: { code: 'ERR_UNAUTHORIZED', message: 'Chưa đăng nhập.' },
      });
    }
    return { authenticated: true, principal };
  });
}
