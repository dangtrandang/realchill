import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import type { EnvConfig } from './config/env.js';
import type { GameConfig } from './config/yaml-loader.js';
import { withTx } from './db/client.js';
import { bootstrapWorld } from './engine/bootstrap.js';
import { DomainError } from './engine/errors.js';
import { registerAdminRoutes } from './api/admin-routes.js';
import { registerAuthRoutes } from './api/auth-routes.js';
import { ensureBootstrapDeviceToken } from './api/auth.js';
import { registerCoreRoutes } from './api/core-routes.js';
import { registerEspRoutes } from './api/esp-routes.js';

export async function buildApp(params: {
  db: DatabaseSync;
  config: GameConfig;
  env: EnvConfig;
  logger?: boolean;
}): Promise<FastifyInstance> {
  const { db, config, env } = params;

  withTx(db, () => {
    bootstrapWorld(db, config, { worldId: 'default' });
    ensureBootstrapDeviceToken(db, 'default', env.bootstrapDeviceToken, Date.now());
  });

  const app = Fastify({
    logger: params.logger ?? true,
    trustProxy: true,
  });

  await app.register(fastifyCookie);

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof DomainError) {
      const world = db.prepare("SELECT state_rev FROM worlds WHERE id = 'default'").get() as
        | { state_rev: number }
        | undefined;
      return reply.code(err.httpStatus).send({
        error: {
          code: err.code,
          message: err.message,
          state_rev: world?.state_rev ?? 0,
        },
      });
    }

    app.log.error(err);
    return reply.code(500).send({
      error: {
        code: 'ERR_INTERNAL',
        message: 'Lỗi nội bộ máy chủ.',
      },
    });
  });

  registerAuthRoutes(app, db, env);
  registerCoreRoutes(app, db, config, env);
  registerEspRoutes(app, db, config, env);
  registerAdminRoutes(app, db, config, env);

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(__dirname, '..', '..', 'web', 'dist');
  if (fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.code(404).send({
          error: { code: 'ERR_NOT_FOUND', message: 'Endpoint không tồn tại.' },
        });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}
