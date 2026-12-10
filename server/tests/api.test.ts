import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { EnvConfig } from '../src/config/env.js';
import { loadGameConfig } from '../src/config/yaml-loader.js';
import { openDatabase } from '../src/db/client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.resolve(__dirname, '..', '..', 'content', 'world');
const config = loadGameConfig(contentDir);

function createTestEnv(): EnvConfig {
  return {
    port: 0,
    dbPath: ':memory:',
    contentDir,
    displayTz: 'Asia/Ho_Chi_Minh',
    ownerPassword: 'test-owner-password-123',
    cookieSecure: false,
    bootstrapDeviceToken: '',
  };
}

describe('Realchill Phase 1 API & Auth Contract', () => {
  it('requires expedition_id, event_id, and choice_id for REPLY_EVENT without affecting existing command schemas', async () => {
    const { BatchCommandsSchema } = await import('../src/commands/command-types.js');
    const validBatch = {
      device_id: 'esp32-desk',
      commands: [{
        idempotency_key: 'esp32-desk:reply:1',
        client_seq: 1,
        command_type: 'REPLY_EVENT',
        payload: { expedition_id: 'exp-1', event_id: 'event-1', choice_id: 'choice-1' },
      }],
    };

    expect(BatchCommandsSchema.safeParse(validBatch).success).toBe(true);
    expect(BatchCommandsSchema.safeParse({
      ...validBatch,
      commands: [{ ...validBatch.commands[0], payload: { expedition_id: 'exp-1', choice_id: 'choice-1' } }],
    }).success).toBe(false);

    const existingCommands = [
      { idempotency_key: 'existing-1', command_type: 'USE_ITEM', payload: { item_id: 'clean_water' } },
      { idempotency_key: 'existing-2', command_type: 'EQUIP_GEAR', payload: { gear_id: 'gear-1' } },
      { idempotency_key: 'existing-3', command_type: 'DISPATCH_EXPEDITION', payload: { zone_id: 'zone-1' } },
    ];
    for (const command of existingCommands) {
      expect(BatchCommandsSchema.safeParse({ device_id: 'esp32-desk', commands: [command] }).success).toBe(true);
    }
  });
  it('enforces Solo Owner Web Auth, revocable ESP32 Device Token, and 403 on admin for devices', async () => {
    const db = openDatabase(':memory:');
    const app = await buildApp({ db, config, env: createTestEnv(), logger: false });

    try {
      const health = await app.inject({ method: 'GET', url: '/api/v1/health' });
      expect(health.statusCode).toBe(200);
      expect(health.json().ok).toBe(true);

      const unauth = await app.inject({ method: 'GET', url: '/api/v1/world/state' });
      expect(unauth.statusCode).toBe(401);

      const badLogin = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { password: 'wrong' },
      });
      expect(badLogin.statusCode).toBe(401);

      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { password: 'test-owner-password-123' },
      });
      expect(login.statusCode).toBe(200);
      const setCookie = login.headers['set-cookie'];
      const cookieHeader = Array.isArray(setCookie) ? setCookie[0]! : String(setCookie);
      expect(cookieHeader).toContain('realchill_session=');
      const cookiePair = cookieHeader.split(';')[0]!;

      const metaRes = await app.inject({
        method: 'GET',
        url: '/api/v1/content/meta',
        headers: { cookie: cookiePair },
      });
      expect(metaRes.statusCode).toBe(200);
      expect(Object.keys(metaRes.json().zones)).toHaveLength(8);

      const tokenCreate = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/device-tokens',
        headers: { cookie: cookiePair },
        payload: { device_id: 'esp32-s3-desk', device_type: 'ESP32', label: 'Mạch bàn' },
      });
      expect(tokenCreate.statusCode).toBe(201);
      const createdToken = tokenCreate.json() as { id: string; token: string };
      expect(createdToken.token.startsWith('rc_')).toBe(true);

      const espStateRes = await app.inject({
        method: 'GET',
        url: '/api/v1/esp/state',
        headers: { authorization: `Bearer ${createdToken.token}` },
      });
      expect(espStateRes.statusCode).toBe(200);
      expect(Buffer.byteLength(espStateRes.body, 'utf8')).toBeLessThanOrEqual(3584);

      const espAdmin = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/devices',
        headers: { authorization: `Bearer ${createdToken.token}` },
      });
      expect(espAdmin.statusCode).toBe(403);

      const revokeRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/admin/device-tokens/${createdToken.id}`,
        headers: { cookie: cookiePair },
      });
      expect(revokeRes.statusCode).toBe(200);

      const espAfterRevoke = await app.inject({
        method: 'GET',
        url: '/api/v1/esp/state',
        headers: { authorization: `Bearer ${createdToken.token}` },
      });
      expect(espAfterRevoke.statusCode).toBe(401);

      const logoutRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { cookie: cookiePair },
      });
      expect(logoutRes.statusCode).toBe(200);
      const afterLogout = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: cookiePair },
      });
      expect(afterLogout.statusCode).toBe(401);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('deduplicates idempotency_key, handles SKIPPED_STALE Outbox, respects ESP32 bounds, and streams valid SQLite backup', async () => {
    const db = openDatabase(':memory:');
    const env = createTestEnv();
    env.bootstrapDeviceToken = 'esp-boot-secret-token';
    const app = await buildApp({ db, config, env, logger: false });

    try {
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { password: env.ownerPassword },
      });
      const cookiePair = String(login.headers['set-cookie']).split(';')[0]!;

      // Web dùng hết 1 hộp herbal_medkit duy nhất trong bootstrap
      const webUse1 = await app.inject({
        method: 'POST',
        url: '/api/v1/commands',
        headers: { cookie: cookiePair, 'x-device-id': 'web-chrome' },
        payload: {
          idempotency_key: 'web-1:medkit',
          command_type: 'USE_ITEM',
          payload: { item_id: 'herbal_medkit' },
        },
      });
      expect(webUse1.statusCode).toBe(200);
      const revAfterWeb = webUse1.json().command_result.resulting_state_rev;

      // Gửi lại đúng idempotency_key đó -> trả lại kết quả cũ, state_rev không tăng
      const webUseReplay = await app.inject({
        method: 'POST',
        url: '/api/v1/commands',
        headers: { cookie: cookiePair, 'x-device-id': 'web-chrome' },
        payload: {
          idempotency_key: 'web-1:medkit',
          command_type: 'USE_ITEM',
          payload: { item_id: 'herbal_medkit' },
        },
      });
      expect(webUseReplay.statusCode).toBe(200);
      expect(webUseReplay.json().command_result.resulting_state_rev).toBe(revAfterWeb);

      const stateRes = await app.inject({
        method: 'GET',
        url: '/api/v1/esp/state',
        headers: { authorization: `Bearer ${env.bootstrapDeviceToken}` },
      });
      const worldId = stateRes.json().world_id as string;
      expect(stateRes.json().protocol_version).toBe(1);
      expect(stateRes.json().state.world_id).toBe(worldId);
      expect(stateRes.json().state.revision).toBe(stateRes.json().revision);

      // ESP32 batch: stale domain failure maps to rejected; successful execution maps accepted.
      const espSync = await app.inject({
        method: 'POST',
        url: '/api/v1/esp/sync',
        headers: { authorization: `Bearer ${env.bootstrapDeviceToken}`, 'x-device-id': 'esp32-desk' },
        payload: {
          protocol_version: 1,
          world_id: worldId,
          device_id: 'esp32-desk',
          commands: [
            { command_id: 'esp32-desk:1:med', client_seq: 1, command_type: 'USE_ITEM', payload: { item_id: 'herbal_medkit' } },
            { command_id: 'esp32-desk:2:water', client_seq: 2, command_type: 'USE_ITEM', payload: { item_id: 'clean_water' } },
          ],
        },
      });
      expect(espSync.statusCode).toBe(200);
      const body = espSync.json();
      expect(body.protocol_version).toBe(1);
      expect(body.results).toHaveLength(2);
      expect(body.results.map((r: { status: string }) => r.status)).toEqual(['rejected', 'accepted']);
      expect(body.world_id).toBe(worldId);
      expect(body.state.world_id).toBe(worldId);
      expect(body.state.revision).toBe(body.revision);
      expect(Buffer.byteLength(JSON.stringify(body.state), 'utf8')).toBeLessThanOrEqual(3584);

      // Kiểm tra mọi encounter trong YAML đều tuân thủ giới hạn hiển thị ESP32
      for (const enc of config.encounters) {
        expect(enc.pages.length).toBeLessThanOrEqual(4);
        for (const p of enc.pages) {
          expect(p.length).toBeLessThanOrEqual(140);
        }
        for (const c of enc.choices) {
          expect(c.label.length).toBeLessThanOrEqual(28);
        }
      }

      // Kiểm tra ledger & admin settings/bootstrap/backup
      const ledgerRes = await app.inject({
        method: 'GET',
        url: '/api/v1/ledger?limit=10',
        headers: { cookie: cookiePair },
      });
      expect(ledgerRes.statusCode).toBe(200);
      expect(ledgerRes.json().items.length).toBeGreaterThanOrEqual(2);

      const settingsRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings',
        headers: { cookie: cookiePair },
        payload: { time_scale: 5, waiting_order_timeout_hours: 24 },
      });
      expect(settingsRes.statusCode).toBe(200);
      expect(settingsRes.json().settings.time_scale).toBe(5);

      const backupRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/backup',
        headers: { cookie: cookiePair },
      });
      expect(backupRes.statusCode).toBe(200);
      expect(backupRes.rawPayload.subarray(0, 15).toString('utf8')).toBe('SQLite format 3');

      const resetRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/bootstrap',
        headers: { cookie: cookiePair },
        payload: { world_seed: 'reset-seed-1', confirm_reset: true },
      });
      expect(resetRes.statusCode).toBe(200);
      expect(resetRes.json().worldSeed).toBe('reset-seed-1');
      expect(resetRes.json().world_id).not.toBe(worldId);
      const stateAfterReset = await app.inject({
        method: 'GET',
        url: '/api/v1/esp/state',
        headers: { authorization: `Bearer ${env.bootstrapDeviceToken}` },
      });
      expect(stateAfterReset.statusCode).toBe(200);
      expect(stateAfterReset.json().world_id).toBe(resetRes.json().world_id);
      const oldWorldReplay = await app.inject({
        method: 'POST', url: '/api/v1/esp/sync',
        headers: { authorization: `Bearer ${env.bootstrapDeviceToken}` },
        payload: {
          protocol_version: 1, world_id: worldId,
          commands: [{ command_id: 'esp32-desk:2:water', command_type: 'USE_ITEM', payload: { item_id: 'clean_water' } }],
        },
      });
      expect(oldWorldReplay.statusCode).toBe(409);
      expect(oldWorldReplay.json().error.code).toBe('WORLD_MISMATCH');
    } finally {
      await app.close();
      db.close();
    }
  });

  it('keeps v1 command receipts across server restart and prevents effects on world mismatch', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'realchill-esp-v1-'));
    const dbPath = path.join(tempDir, 'restart.sqlite');
    const env = createTestEnv();
    env.dbPath = dbPath;
    env.bootstrapDeviceToken = 'esp-v1-restart-token';
    const auth = { authorization: `Bearer ${env.bootstrapDeviceToken}` };
    let db = openDatabase(dbPath);
    let app = await buildApp({ db, config, env, logger: false });

    try {
      const state = await app.inject({ method: 'GET', url: '/api/v1/esp/state', headers: auth });
      expect(state.statusCode).toBe(200);
      const worldId = state.json().world_id as string;
      const command = { command_id: 'timeout-after-commit', command_type: 'USE_ITEM', payload: { item_id: 'clean_water' } };
      const payload = { protocol_version: 1, world_id: worldId, commands: [command] };
      const committed = await app.inject({ method: 'POST', url: '/api/v1/esp/sync', headers: auth, payload });
      expect(committed.statusCode).toBe(200);
      expect(committed.json().results).toEqual([{ command_id: command.command_id, status: 'accepted' }]);
      const committedRevision = committed.json().revision;

      // Response-loss simulation: replay the command as if its first response timed out.
      const retry = await app.inject({ method: 'POST', url: '/api/v1/esp/sync', headers: auth, payload });
      expect(retry.statusCode).toBe(200);
      expect(retry.json().results).toEqual(committed.json().results);
      expect(retry.json().revision).toBe(committedRevision);

      const beforeMismatch = (db.prepare("SELECT qty FROM inventory_stacks WHERE world_id='default' AND item_id='clean_water'").get() as { qty: number }).qty;
      const mismatch = await app.inject({
        method: 'POST', url: '/api/v1/esp/sync', headers: auth,
        payload: { ...payload, world_id: 'stale-world', commands: [{ ...command, command_id: 'must-not-run' }] },
      });
      expect(mismatch.statusCode).toBe(409);
      expect(mismatch.json().error.code).toBe('WORLD_MISMATCH');
      const afterMismatch = (db.prepare("SELECT qty FROM inventory_stacks WHERE world_id='default' AND item_id='clean_water'").get() as { qty: number }).qty;
      expect(afterMismatch).toBe(beforeMismatch);

      const malformed = await app.inject({
        method: 'POST', url: '/api/v1/esp/sync', headers: auth,
        payload: { protocol_version: 1, world_id: worldId, commands: [{ command_id: 'invalid-ack', command_type: 'NOPE', payload: {} }] },
      });
      expect(malformed.statusCode).toBe(400);

      await app.close();
      db.close();
      db = openDatabase(dbPath);
      app = await buildApp({ db, config, env, logger: false });
      const afterRestart = await app.inject({ method: 'POST', url: '/api/v1/esp/sync', headers: auth, payload });
      expect(afterRestart.statusCode).toBe(200);
      expect(afterRestart.json().results).toEqual(committed.json().results);
      expect(afterRestart.json().revision).toBe(committedRevision);
      const conflict = await app.inject({
        method: 'POST', url: '/api/v1/esp/sync', headers: auth,
        payload: { ...payload, commands: [{ ...command, payload: { item_id: 'canned_food' } }] },
      });
      expect(conflict.statusCode).toBe(200);
      expect(conflict.json().results).toEqual([{
        command_id: command.command_id, status: 'rejected', reason: 'IDEMPOTENCY_CONFLICT',
        message: 'command_id đã được dùng với nội dung khác.',
      }]);
      expect(conflict.json().results).toHaveLength(payload.commands.length);
      expect(conflict.json().results.some((item: { status: string }) => item.status === 'pending')).toBe(false);
    } finally {
      await app.close();
      db.close();
      try { fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* temp-only Windows SQLite handle cleanup */ }
    }
  });
});
