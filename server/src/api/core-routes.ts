import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { advanceWorldTo } from '../clock/catchup.js';
import {
  executeBatchCommands,
  executeSingleCommand,
  upsertDeviceSession,
} from '../commands/command-handler.js';
import { BatchCommandsSchema, CommandInputSchema } from '../commands/command-types.js';
import type { EnvConfig } from '../config/env.js';
import type { GameConfig } from '../config/yaml-loader.js';
import { withGameplayTx, withTx } from '../db/client.js';
import { makeAuthGuard } from './auth.js';
import { buildCoreWorldState } from './state-view.js';

export function registerCoreRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  config: GameConfig,
  env: EnvConfig
): void {
  const guard = makeAuthGuard(db, env, false);

  app.get('/api/v1/health', async () => {
    const row = db.prepare('SELECT config_version, state_rev FROM worlds WHERE id = ?').get('default') as
      | { config_version: string; state_rev: number }
      | undefined;
    return {
      ok: true,
      sqlite: 'WAL',
      world_ready: Boolean(row),
      config_version: row?.config_version ?? '1.0',
      state_rev: row?.state_rev ?? 0,
    };
  });

  app.get('/api/v1/content/meta', { preHandler: guard }, async () => {
    return {
      buildings: config.buildings,
      zones: config.zones,
      items: config.items,
      recipes: config.recipes,
      backgrounds: config.backgrounds,
      gear_rarities: config.gear.rarities,
      affixes: config.gear.affixes,
      affix_caps: config.gear.affix_caps,
      resources: config.resources,
      workbench_repair_cost: config.workbenchRepairCost,
      story_tapes_total: config.storyTapes.length,
    };
  });

  app.get('/api/v1/world/state', { preHandler: guard }, async (req) => {
    const now = Date.now();
    return withGameplayTx(db, 'default', () => {
      advanceWorldTo(db, config, 'default', now);
      const state = buildCoreWorldState(db, config, 'default', now);
      upsertDeviceSession(
        db,
        'default',
        { deviceId: req.auth!.deviceId, deviceType: req.auth!.deviceType, ip: req.ip },
        state.world.state_rev,
        now
      );
      return state;
    });
  });

  app.post('/api/v1/commands', { preHandler: guard }, async (req, reply) => {
    const parsed = CommandInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'ERR_INVALID_PAYLOAD', message: parsed.error.message },
      });
    }
    const now = Date.now();
    const commandResult = executeSingleCommand(
      db,
      config,
      'default',
      parsed.data,
      { deviceId: req.auth!.deviceId, deviceType: req.auth!.deviceType, ip: req.ip },
      now
    );
    const state = withTx(db, () => buildCoreWorldState(db, config, 'default', now));
    return { command_result: commandResult, state };
  });

  app.post('/api/v1/commands/batch', { preHandler: guard }, async (req, reply) => {
    const parsed = BatchCommandsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'ERR_INVALID_PAYLOAD', message: parsed.error.message },
      });
    }
    const now = Date.now();
    const results = executeBatchCommands(
      db,
      config,
      'default',
      parsed.data.commands,
      {
        deviceId: req.auth!.deviceId,
        deviceType: req.auth!.deviceType,
        ip: req.ip,
      },
      now
    );
    const state = withTx(db, () => buildCoreWorldState(db, config, 'default', now));
    return { results, state };
  });

  app.get('/api/v1/ledger', { preHandler: guard }, async (req) => {
    const q = req.query as { before_seq?: string; limit?: string };
    const limit = Math.min(100, Math.max(1, Number(q.limit ?? 30) || 30));
    const beforeSeq = q.before_seq ? Number(q.before_seq) : null;

    const rows = beforeSeq
      ? db
          .prepare(
            `SELECT * FROM event_ledger
             WHERE world_id = 'default' AND seq < ?
             ORDER BY seq DESC LIMIT ?`
          )
          .all(beforeSeq, limit)
      : db
          .prepare(
            `SELECT * FROM event_ledger
             WHERE world_id = 'default'
             ORDER BY seq DESC LIMIT ?`
          )
          .all(limit);

    return { items: rows };
  });
}
