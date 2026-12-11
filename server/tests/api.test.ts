import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { EnvConfig } from '../src/config/env.js';
import { loadGameConfig } from '../src/config/yaml-loader.js';
import { openDatabase } from '../src/db/client.js';
import { dispatchExpedition } from '../src/engine/expedition.js';
import { buildEspState } from '../src/api/state-view.js';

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
      expect(Buffer.byteLength(espStateRes.body, 'utf8')).toBeGreaterThan(0);
      expect((await app.inject({
        method: 'GET', url: '/api/v1/esp/state',
        headers: { authorization: `Bearer ${createdToken.token}`, 'x-device-id': 'esp32-s3-desk' },
      })).statusCode).toBe(200);
      expect((await app.inject({
        method: 'GET', url: '/api/v1/esp/state',
        headers: { authorization: `Bearer ${createdToken.token}`, 'x-device-id': 'identity-B' },
      })).statusCode).toBe(400);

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
        headers: { cookie: cookiePair },
        payload: {
          idempotency_key: 'web-1:medkit',
          command_type: 'USE_ITEM',
          payload: { item_id: 'herbal_medkit' },
        },
      });
      expect(webUse1.statusCode).toBe(200);
      const revAfterWeb = webUse1.json().command_result.resulting_state_rev;
      const identityAttempt = await app.inject({
        method: 'POST', url: '/api/v1/commands', headers: { cookie: cookiePair },
        payload: { idempotency_key: 'web-identity-test', device_id: 'attacker-B', command_type: 'USE_ITEM', payload: { item_id: 'clean_water' } },
      });
      expect(identityAttempt.statusCode).toBe(200);
      expect((db.prepare("SELECT device_id FROM command_idempotency WHERE idempotency_key = 'web-identity-test'").get() as { device_id: string }).device_id).toBe('web-owner');

      // Gửi lại đúng idempotency_key đó -> trả lại kết quả cũ, state_rev không tăng
      const webUseReplay = await app.inject({
        method: 'POST',
        url: '/api/v1/commands',
        headers: { cookie: cookiePair },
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
        headers: { authorization: `Bearer ${env.bootstrapDeviceToken}` },
        payload: {
          protocol_version: 1,
          world_id: worldId,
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
      expect(Buffer.byteLength(JSON.stringify(body.state), 'utf8')).toBeGreaterThan(0);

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
      expect(stateAfterReset.json().revision).toBe(1);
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

  it('replays an accepted REPLY_EVENT through ESP sync without applying gameplay twice', async () => {
    const db = openDatabase(':memory:');
    const env = createTestEnv();
    env.bootstrapDeviceToken = 'reply-replay-token';
    const app = await buildApp({ db, config, env, logger: false });
    try {
      const stateRes = await app.inject({ method: 'GET', url: '/api/v1/esp/state', headers: { authorization: `Bearer ${env.bootstrapDeviceToken}` } });
      const worldId = stateRes.json().world_id as string;
      const now = Date.now();
      const exp = dispatchExpedition(db, config, 'default', 'old_tenement', now);
      const enc = config.encounters[0]!;
      const choice = enc.choices[0]!;
      db.prepare(`UPDATE expeditions SET phase='WAITING_ORDER', elapsed_active_sec=?, paused_at_utc_ms=?, waiting_order_deadline_utc_ms=NULL, pending_event_json=? WHERE id=?`)
        .run(exp.travel_out_sec + exp.explore_sec / 2, now, JSON.stringify({ id: enc.id, kind: 'ENCOUNTER', title: enc.title, pages: enc.pages, choices: enc.choices.map(({ id, label }) => ({ id, label })) }), exp.id);
      const payload = { protocol_version: 1, world_id: worldId, commands: [{ command_id: 'reply-once-1', command_type: 'REPLY_EVENT', payload: { expedition_id: exp.id, event_id: enc.id, choice_id: choice.id } }] };
      const auth = { authorization: `Bearer ${env.bootstrapDeviceToken}` };
      const first = await app.inject({ method: 'POST', url: '/api/v1/esp/sync', headers: auth, payload });
      expect(first.statusCode).toBe(200);
      expect(first.json().results).toEqual([{ command_id: 'reply-once-1', status: 'accepted' }]);
      const afterFirst = {
        expedition: db.prepare('SELECT phase, chosen_option_id, staged_loot_json FROM expeditions WHERE id=?').get(exp.id),
        scavenger: db.prepare('SELECT hp, radiation, morale FROM scavengers WHERE id=?').get(exp.scavenger_id),
        ledger: (db.prepare("SELECT COUNT(*) AS n FROM event_ledger WHERE world_id='default' AND event_type='EXPEDITION_EVENT_REPLIED'").get() as { n: number }).n,
      };
      expect((afterFirst.expedition as { phase: string }).phase).toBe('RETURNING');
      const retry = await app.inject({ method: 'POST', url: '/api/v1/esp/sync', headers: auth, payload });
      expect(retry.statusCode).toBe(200);
      expect(retry.json().results).toEqual(first.json().results);
      expect(retry.json().revision).toBe(first.json().revision);
      expect({
        expedition: db.prepare('SELECT phase, chosen_option_id, staged_loot_json FROM expeditions WHERE id=?').get(exp.id),
        scavenger: db.prepare('SELECT hp, radiation, morale FROM scavengers WHERE id=?').get(exp.scavenger_id),
        ledger: (db.prepare("SELECT COUNT(*) AS n FROM event_ledger WHERE world_id='default' AND event_type='EXPEDITION_EVENT_REPLIED'").get() as { n: number }).n,
      }).toEqual(afterFirst);
    } finally { await app.close(); db.close(); }
  });

  it('preserves complete large ESP core payload and reports inbox truncation', async () => {
    const db = openDatabase(':memory:');
    const env = createTestEnv();
    env.bootstrapDeviceToken = 'large-state-token';
    const app = await buildApp({ db, config, env, logger: false });
    try {
      const auth = { authorization: `Bearer ${env.bootstrapDeviceToken}` };
      const initial = await app.inject({ method: 'GET', url: '/api/v1/esp/state', headers: auth });
      const worldId = initial.json().world_id as string;
      const now = Date.now();
      const exp = dispatchExpedition(db, config, 'default', 'old_tenement', now);
      const enc = config.encounters[0]!;
      db.prepare(`UPDATE expeditions SET phase='WAITING_ORDER', pending_event_json=? WHERE id=?`).run(
        JSON.stringify({ id: enc.id, kind: 'ENCOUNTER', title: enc.title, pages: enc.pages, choices: enc.choices.map(({ id, label }) => ({ id, label })) }), exp.id);
      const insertStack = db.prepare('INSERT INTO inventory_stacks (world_id,item_id,qty) VALUES (?,?,?)');
      for (let i = 0; i < 120; i++) insertStack.run('default', `fixture_item_${String(i).padStart(3, '0')}`, i + 1);
      db.prepare("DELETE FROM event_ledger WHERE world_id='default'").run();
      const insertLedger = db.prepare(`INSERT INTO event_ledger (event_id, world_id, event_type, actor_type, location, summary_short, occurred_at_utc_ms) VALUES (?, 'default', 'FIXTURE', 'SYSTEM', 'test', ?, ?)`);
      for (let i = 0; i < 8; i++) insertLedger.run(`fixture-ledger-${i}`, `fixture-ledger-${i}`, now + i);
      const state = buildEspState(db, config, 'default', now);
      expect(Buffer.byteLength(JSON.stringify(state), 'utf8')).toBeGreaterThan(3584);
      expect(Object.keys(state.cache.stacks).filter((key) => key.startsWith('fixture_item_'))).toHaveLength(120);
      expect(state.cache.stacks.fixture_item_000).toBe(1);
      expect(state.cache.stacks.fixture_item_119).toBe(120);
      expect(state.cache.gear.length).toBeGreaterThan(0);
      expect(state.actions.some((action) => action.cmd === 'REPLY_EVENT')).toBe(true);
      expect(state.pending_event?.pages).toEqual(enc.pages);
      expect(state.pending_event?.choices).toHaveLength(enc.choices.length);
      expect(state.inbox).toHaveLength(5);
      expect(state.inbox_truncated).toBe(true);
      db.prepare("DELETE FROM event_ledger WHERE event_id IN ('fixture-ledger-5','fixture-ledger-6','fixture-ledger-7')").run();
      const fiveRowsState = buildEspState(db, config, 'default', now);
      expect(fiveRowsState.inbox).toHaveLength(5);
      expect(fiveRowsState.inbox_truncated).toBe(false);
    } finally { await app.close(); db.close(); }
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
