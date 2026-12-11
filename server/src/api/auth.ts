import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import type { EnvConfig } from '../config/env.js';

export const SESSION_COOKIE_NAME = 'realchill_session';
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;

export interface AuthPrincipal {
  kind: 'OWNER_WEB' | 'DEVICE';
  deviceId: string;
  deviceType: 'WEB' | 'ESP32' | 'ANDROID';
  tokenId?: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthPrincipal;
  }
}

export function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function verifyOwnerPassword(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createWebSession(
  db: DatabaseSync,
  worldId: string,
  nowUtcMs: number,
  userAgent?: string
): { sessionToken: string; expiresAtUtcMs: number } {
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const expiresAtUtcMs = nowUtcMs + SESSION_TTL_MS;
  db.prepare(
    `INSERT INTO web_sessions (session_id_hash, world_id, created_at_utc_ms, expires_at_utc_ms, user_agent)
     VALUES (?, ?, ?, ?, ?)`
  ).run(sha256Hex(sessionToken), worldId, nowUtcMs, expiresAtUtcMs, userAgent ?? null);
  return { sessionToken, expiresAtUtcMs };
}

export function revokeWebSession(db: DatabaseSync, sessionToken: string, nowUtcMs: number): void {
  db.prepare('UPDATE web_sessions SET revoked_at_utc_ms = ? WHERE session_id_hash = ?').run(
    nowUtcMs,
    sha256Hex(sessionToken)
  );
}

export function createDeviceToken(
  db: DatabaseSync,
  worldId: string,
  params: { deviceId: string; deviceType: 'ESP32' | 'ANDROID'; label: string },
  nowUtcMs: number
): { id: string; plaintextToken: string } {
  const id = `dt_${crypto.randomBytes(8).toString('hex')}`;
  const plaintextToken = `rc_${crypto.randomBytes(24).toString('base64url')}`;
  db.prepare(
    `INSERT INTO device_tokens (id, world_id, device_id, device_type, label, token_hash, created_at_utc_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    worldId,
    params.deviceId,
    params.deviceType,
    params.label,
    sha256Hex(plaintextToken),
    nowUtcMs
  );
  return { id, plaintextToken };
}

export function ensureBootstrapDeviceToken(
  db: DatabaseSync,
  worldId: string,
  bootstrapToken: string,
  nowUtcMs: number
): void {
  if (!bootstrapToken) return;
  const countRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM device_tokens WHERE world_id = ?')
    .get(worldId) as { cnt: number };
  if (countRow.cnt > 0) return;

  db.prepare(
    `INSERT INTO device_tokens (id, world_id, device_id, device_type, label, token_hash, created_at_utc_ms)
     VALUES (?, ?, 'esp32-default', 'ESP32', 'ESP32 Bootstrap Token', ?, ?)`
  ).run(`dt_boot_${crypto.randomBytes(4).toString('hex')}`, worldId, sha256Hex(bootstrapToken), nowUtcMs);
}

export function resolveRequestAuth(
  req: FastifyRequest,
  db: DatabaseSync,
  nowUtcMs: number
): AuthPrincipal | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const rawToken = authHeader.slice(7).trim();
    if (!rawToken) return null;
    const row = db
      .prepare(
        `SELECT id, device_id, device_type
         FROM device_tokens
         WHERE token_hash = ? AND revoked_at_utc_ms IS NULL`
      )
      .get(sha256Hex(rawToken)) as
      | { id: string; device_id: string; device_type: 'ESP32' | 'ANDROID' }
      | undefined;
    if (!row) return null;
    db.prepare('UPDATE device_tokens SET last_used_at_utc_ms = ? WHERE id = ?').run(
      nowUtcMs,
      row.id
    );
    const headerDevId = typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'].trim() : undefined;
    if (headerDevId && headerDevId !== row.device_id) {
      return null;
    }
    return {
      kind: 'DEVICE',
      deviceId: row.device_id,
      deviceType: row.device_type,
      tokenId: row.id,
    };
  }

  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const sess = db
      .prepare(
        `SELECT session_id_hash, expires_at_utc_ms
         FROM web_sessions
         WHERE session_id_hash = ? AND revoked_at_utc_ms IS NULL`
      )
      .get(sha256Hex(cookieToken)) as
      | { session_id_hash: string; expires_at_utc_ms: number }
      | undefined;
    if (!sess || sess.expires_at_utc_ms <= nowUtcMs) return null;
    const headerDevId = typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'].trim() : undefined;
    if (headerDevId && headerDevId !== 'web-owner') return null;
    return {
      kind: 'OWNER_WEB',
      deviceId: 'web-owner',
      deviceType: 'WEB',
    };
  }

  return null;
}

export function makeAuthGuard(db: DatabaseSync, _env: EnvConfig, ownerWebOnly = false) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const authHeader = req.headers.authorization;
    const deviceHeader = typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'].trim() : undefined;
    if (deviceHeader && authHeader?.startsWith('Bearer ')) {
      const tokenRow = db.prepare('SELECT device_id FROM device_tokens WHERE token_hash = ? AND revoked_at_utc_ms IS NULL').get(sha256Hex(authHeader.slice(7).trim())) as { device_id: string } | undefined;
      if (tokenRow && deviceHeader !== tokenRow.device_id) {
        return reply.code(400).send({ error: { code: 'ERR_DEVICE_ID_MISMATCH', message: 'X-Device-Id must match the authenticated device.' } });
      }
    }
    if (deviceHeader && !authHeader && req.cookies?.[SESSION_COOKIE_NAME] && deviceHeader !== 'web-owner') {
      return reply.code(400).send({ error: { code: 'ERR_DEVICE_ID_MISMATCH', message: 'Web owner identity is fixed.' } });
    }
    const principal = resolveRequestAuth(req, db, Date.now());
    if (!principal) {
      return reply.code(401).send({
        error: { code: 'ERR_UNAUTHORIZED', message: 'Chưa xác thực hoặc phiên đã hết hạn.' },
      });
    }
    if (ownerWebOnly && principal.kind !== 'OWNER_WEB') {
      return reply.code(403).send({
        error: { code: 'ERR_FORBIDDEN', message: 'Chỉ phiên quản trị Web của chủ sở hữu mới được phép.' },
      });
    }
    req.auth = principal;
  };
}
