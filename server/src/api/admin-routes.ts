import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { advanceWorldTo } from '../clock/catchup.js';
import type { EnvConfig } from '../config/env.js';
import type { GameConfig } from '../config/yaml-loader.js';
import { backupDatabase, withTx } from '../db/client.js';
import { bootstrapWorld } from '../engine/bootstrap.js';
import { createDeviceToken, makeAuthGuard } from './auth.js';

const BootstrapBodySchema = z.object({
  world_seed: z.string().min(1).max(120).optional(),
  confirm_reset: z.boolean().default(false),
});

const SettingsBodySchema = z.object({
  time_scale: z.number().min(1).max(1000).optional(),
  god_mode: z.boolean().optional(),
  waiting_order_timeout_hours: z.union([
    z.literal(0),
    z.literal(12),
    z.literal(24),
    z.literal(36),
  ]).optional(),
});

const TestEncounterSchema = z.object({
  encounter_id: z.string().min(1).max(80).optional(),
});

const CreateTokenSchema = z.object({
  device_id: z.string().min(1).max(80),
  device_type: z.enum(['ESP32', 'ANDROID']),
  label: z.string().min(1).max(80),
});

export function registerAdminRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  config: GameConfig,
  env: EnvConfig
): void {
  const ownerGuard = makeAuthGuard(db, env, true);

  app.post('/api/v1/admin/bootstrap', { preHandler: ownerGuard }, async (req, reply) => {
    const parsed = BootstrapBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'ERR_INVALID_PAYLOAD', message: parsed.error.message },
      });
    }
    const existing = db.prepare("SELECT 1 FROM worlds WHERE id = 'default'").get();
    if (existing && !parsed.data.confirm_reset) {
      return reply.code(409).send({
        error: {
          code: 'ERR_STALE_COMMAND',
          message: 'Thế giới đã tồn tại. Truyền confirm_reset=true để tạo lại.',
        },
      });
    }

    const res = withTx(db, () =>
      bootstrapWorld(db, config, {
        worldId: 'default',
        worldSeed: parsed.data.world_seed,
        nowUtcMs: Date.now(),
        resetExisting: Boolean(existing),
      })
    );
    return { ok: true, ...res, world_id: res.protocolWorldId };
  });

  app.patch('/api/v1/admin/settings', { preHandler: ownerGuard }, async (req, reply) => {
    const parsed = SettingsBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'ERR_INVALID_PAYLOAD', message: parsed.error.message },
      });
    }
    withTx(db, () => {
      advanceWorldTo(db, config, 'default', Date.now());
      if (parsed.data.time_scale !== undefined) {
        db.prepare("UPDATE worlds SET time_scale = ? WHERE id = 'default'").run(
          parsed.data.time_scale
        );
      }
      if (parsed.data.waiting_order_timeout_hours !== undefined) {
        db.prepare("UPDATE worlds SET waiting_order_timeout_hours = ? WHERE id = 'default'").run(
          parsed.data.waiting_order_timeout_hours
        );
      }
      if (parsed.data.god_mode !== undefined) {
        db.prepare("UPDATE worlds SET god_mode = ? WHERE id = 'default'").run(
          parsed.data.god_mode ? 1 : 0
        );
      }
    });
    const row = db
      .prepare("SELECT time_scale, waiting_order_timeout_hours, god_mode FROM worlds WHERE id = 'default'")
      .get();
    return { ok: true, settings: row };
  });

  app.post('/api/v1/admin/test-encounter', { preHandler: ownerGuard }, async (req, reply) => {
    const parsed = TestEncounterSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: { code: 'ERR_INVALID_PAYLOAD', message: parsed.error.message } });
    }
    const encounter = parsed.data.encounter_id
      ? config.encounters.find((item) => item.id === parsed.data.encounter_id)
      : config.encounters[0];
    if (!encounter) {
      return reply.code(404).send({ error: { code: 'ERR_NOT_FOUND', message: 'Không tìm thấy encounter.' } });
    }
    const result = withTx(db, () => {
      advanceWorldTo(db, config, 'default', Date.now());
      const exp = db.prepare("SELECT * FROM expeditions WHERE world_id = 'default' AND phase IN ('TRAVELING_OUT', 'EXPLORING') ORDER BY started_at_utc_ms DESC LIMIT 1").get() as
        | { id: string; phase: string; elapsed_active_sec: number; travel_out_sec: number; explore_sec: number; phase_started_at_utc_ms: number; paused_at_utc_ms: number | null }
        | undefined;
      if (!exp) return { error: 'Cần có chuyến thám hiểm đang đi hoặc khám phá để gắn sự kiện.' };
      const now = Date.now();
      const payload = {
        id: `dev_${encounter.id}_${now}`,
        kind: 'ENCOUNTER',
        title: `[TEST] ${encounter.title}`,
        pages: encounter.pages,
        choices: encounter.choices.map((choice) => ({ id: choice.id, label: choice.label })),
      };
      const elapsed = exp.phase === 'TRAVELING_OUT'
        ? exp.travel_out_sec + exp.explore_sec * 0.5
        : exp.elapsed_active_sec;
      db.prepare(`UPDATE expeditions SET phase = 'WAITING_ORDER', elapsed_active_sec = ?, paused_at_utc_ms = ?, waiting_order_deadline_utc_ms = NULL, pending_event_json = ?, chosen_option_id = NULL WHERE id = ?`)
        .run(elapsed, now, JSON.stringify(payload), exp.id);
      db.prepare("UPDATE worlds SET state_rev = state_rev + 1 WHERE id = 'default'").run();
      return { expedition_id: exp.id, event_title: payload.title };
    });
    if ('error' in result) {
      return reply.code(409).send({ error: { code: 'ERR_SCAVENGER_BUSY', message: result.error } });
    }
    return { ok: true, ...result };
  });

  app.get('/api/v1/admin/backup', { preHandler: ownerGuard }, async (_req, reply) => {
    const tmpFile = path.join(os.tmpdir(), `realchill-backup-${Date.now()}.db`);
    try {
      await backupDatabase(db, tmpFile);
      const buf = fs.readFileSync(tmpFile);
      reply.header('Content-Type', 'application/octet-stream');
      reply.header('Content-Disposition', 'attachment; filename="realchill-backup.db"');
      return reply.send(buf);
    } finally {
      if (fs.existsSync(tmpFile)) {
        fs.unlinkSync(tmpFile);
      }
    }
  });

  app.get('/api/v1/admin/devices', { preHandler: ownerGuard }, async () => {
    const devices = db
      .prepare("SELECT * FROM device_sessions WHERE world_id = 'default' ORDER BY last_seen_at_utc_ms DESC")
      .all();
    return { devices };
  });

  app.get('/api/v1/admin/device-tokens', { preHandler: ownerGuard }, async () => {
    const tokens = db
      .prepare(
        `SELECT id, device_id, device_type, label, created_at_utc_ms, last_used_at_utc_ms, revoked_at_utc_ms
         FROM device_tokens
         WHERE world_id = 'default'
         ORDER BY created_at_utc_ms DESC`
      )
      .all();
    return { tokens };
  });

  app.post('/api/v1/admin/device-tokens', { preHandler: ownerGuard }, async (req, reply) => {
    const parsed = CreateTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'ERR_INVALID_PAYLOAD', message: parsed.error.message },
      });
    }
    const created = createDeviceToken(
      db,
      'default',
      {
        deviceId: parsed.data.device_id,
        deviceType: parsed.data.device_type,
        label: parsed.data.label,
      },
      Date.now()
    );
    return reply.code(201).send({
      id: created.id,
      device_id: parsed.data.device_id,
      device_type: parsed.data.device_type,
      label: parsed.data.label,
      token: created.plaintextToken,
    });
  });

  app.delete('/api/v1/admin/device-tokens/:id', { preHandler: ownerGuard }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const res = db
      .prepare(
        "UPDATE device_tokens SET revoked_at_utc_ms = ? WHERE id = ? AND world_id = 'default' AND revoked_at_utc_ms IS NULL"
      )
      .run(Date.now(), id);
    if (res.changes === 0) {
      return reply.code(404).send({
        error: { code: 'ERR_NOT_FOUND', message: 'Không tìm thấy device token đang hoạt động.' },
      });
    }
    return { ok: true, revoked_id: id };
  });
}
