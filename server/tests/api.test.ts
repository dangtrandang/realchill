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

      // ESP32 offline Outbox đồng bộ [USE_ITEM(herbal_medkit) -> stale, USE_ITEM(clean_water) -> ok]
      const espSync = await app.inject({
        method: 'POST',
        url: '/api/v1/esp/sync',
        headers: { authorization: `Bearer ${env.bootstrapDeviceToken}` },
        payload: {
          device_id: 'esp32-desk',
          commands: [
            {
              idempotency_key: 'esp32-desk:1:med',
              client_seq: 1,
              command_type: 'USE_ITEM',
              payload: { item_id: 'herbal_medkit' },
            },
            {
              idempotency_key: 'esp32-desk:2:water',
              client_seq: 2,
              command_type: 'USE_ITEM',
              payload: { item_id: 'clean_water' },
            },
          ],
        },
      });
      expect(espSync.statusCode).toBe(200);
      const body = espSync.json();
      expect(body.applied).toBe(1);
      expect(body.skipped).toBe(1);
      expect(body.results[0].status).toBe('SKIPPED_STALE');
      expect(body.results[1].status).toBe('APPLIED');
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
    } finally {
      await app.close();
      db.close();
    }
  });
});
