# ESP Protocol v1 Production Rollout Plan

**Status:** Prepared only — no production migration, backup, deploy, reset, or data mutation has been performed.

> **Thẩm quyền:** Đây là kế hoạch rollout/migration được chuẩn bị trước đó, không phải xác nhận runtime production hiện tại và không thay thế contract [VPS_SOURCE_OF_TRUTH.md](VPS_SOURCE_OF_TRUTH.md). Không thực hiện các bước, lệnh hoặc request có khả năng ghi/reset chỉ dựa trên nội dung tài liệu này. Trước mỗi firmware build, làm theo [ESP32_FIRMWARE_BUILD_PROCEDURE.md](ESP32_FIRMWARE_BUILD_PROCEDURE.md).

## Findings from code and isolated clone

- This server uses SQLite (`node:sqlite`) with WAL. No PostgreSQL driver or PostgreSQL migration path is present. Migration `005_esp_sync_protocol.sql` is SQLite-specific (`PRAGMA`, SQLite `ALTER TABLE`) and must not be sent to PostgreSQL.
- Startup calls `openDatabase()` and automatically applies unapplied SQL migrations inside `BEGIN IMMEDIATE` transactions. `docker compose up -d --build` therefore deploys the image and runs migration 005 at startup; there is no separate supported production migration command.
- Migration 005 adds `esp_command_receipts`, its composite primary key `(device_id, command_id)`, payload-hash length validation and created-time index; adds/backfills `worlds.protocol_world_id`, then adds a unique index. It does not delete or rewrite gameplay rows. The backfill preserves `default` for the current logical world and assigns existing non-default IDs to themselves before uniqueness is enforced.
- Tested on a disposable SQLite database constructed with migrations 001–004 and representative world, inventory, ledger, device-token and legacy command rows. Those existing values remained unchanged; receipt PK/FK/index/hash constraints and migration bookkeeping passed. No production copy was accessed.
- The new ESP API is breaking relative to old firmware and the old backend: v1 firmware expects envelopes, while old firmware sends the legacy sync body. The current v1 server rejects legacy sync bodies with 400 and returns an envelope GET. There is no dual-protocol negotiation.

## Rollout prerequisites

1. Confirm the actual VPS checkout is the intended `Realchill` commit and that `./data/game.db` is the database mounted at `/app/data/game.db`.
2. Check the production database's migration ledger and world count using an offline clone first. Migration 005 assumes the current one-world production schema. The included backfill handles multiple distinct world IDs, but the actual rows must still be inspected before rollout.
3. Confirm owner login works and the ESP device bearer token is known, not revoked, and its device ID is the one configured in firmware. Protect credentials and backup files.
4. Stage the same Docker image and migration against a recent, access-controlled copy of production data. Run tests and GET/POST/retry/reset scenarios only on staging; never use production reset for a smoke test.
5. Schedule a short maintenance window. Because there is no compatibility mode, keep the device from syncing during the backend/firmware transition.

## Backup before deployment

Preferred method: use the authenticated **Admin → Backup** action, which calls the SQLite online backup API, download the resulting `.db` to a protected host, and verify the file is non-empty and opens read-only with SQLite. Keep at least one additional off-host copy and record its checksum.

The existing owner-only endpoint is `GET /api/v1/admin/backup`. It requires the owner session cookie; do not put the password, session cookie, device token, or backup in shell history or public logs. Do not use a raw `cp ./data/game.db` while the server is running in WAL mode.

If the UI/API backup cannot be retrieved, stop and resolve that before proceeding; do not improvise a live WAL file copy. Any alternative should use SQLite's online backup facility or a cleanly stopped database and preserve all required SQLite files.

## Preflight / record state (read-only)

Run on the VPS from the stack directory, before touching the stack:

```bash
cd /opt/stacks/realchill
docker compose ps
docker compose logs --tail=100 realchill
curl -fsS https://t09.hongngochuyenhoc.com/api/v1/health
```

Expected health fields include `ok: true`, `sqlite: "WAL"`, `world_ready: true`, and current `state_rev`. Record these values and current application image/commit. Do not print environment secrets.

## Deployment sequence (requires explicit approval)

There is no safe staggered backend-first or firmware-first rollout for this breaking API. Recommended sequence:

1. Take and verify backup; confirm staging passed.
2. Put the ESP32 offline / pause its sync and announce maintenance.
3. Build/deploy the reviewed backend revision. **The startup migration executes automatically at this step.**
4. Wait for container health; inspect logs for migration or SQLite errors and verify migration ledger on the mounted database.
5. Run GET-only checks, then one explicitly approved low-impact command with a known valid item and known available quantity. Record before/after state and the command ID.
6. Verify same-ID retry returns same ACK without another state effect.
7. Flash/configure the v1 firmware only after backend v1 is healthy. Restore connectivity and verify GET envelope and sync.
8. Do not issue an admin world reset as rollout verification. Validate reset mismatch on staging. A real production reset is a separately approved destructive game operation.

Build/deploy command (do not run until approved):

```bash
cd /opt/stacks/realchill
docker compose up -d --build
```

This may rebuild both web and server; the server process applies pending migrations at startup.

## Post-deploy health and smoke tests

Health is safe/read-only:

```bash
curl -fsS https://t09.hongngochuyenhoc.com/api/v1/health
```

GET test (bearer token must be supplied securely; do not paste it into shared logs):

```bash
curl -fsS -H "Authorization: Bearer ${ESP_DEVICE_TOKEN}" \
  -H "X-Device-Id: ${ESP_DEVICE_ID}" \
  https://t09.hongngochuyenhoc.com/api/v1/esp/state
```

Verify `protocol_version == 1`, non-empty `world_id`, numeric `revision`, and that `state.world_id` / `state.revision` equal the envelope. The current build's state object also contains legacy `rev` for compatibility with other consumers.

Command acceptance changes production gameplay state. Do not run until the owner approves a specific command and its expected effect. The example below consumes one `clean_water` and increases base water according to current content configuration; verify inventory and effect first. Generate a unique ID once and keep it unchanged for retry:

```bash
export ESP_WORLD_ID='<world_id returned by GET>'
export ESP_COMMAND_ID='<unique persisted command id>'
curl -fsS -X POST https://t09.hongngochuyenhoc.com/api/v1/esp/sync \
  -H "Authorization: Bearer ${ESP_DEVICE_TOKEN}" \
  -H "X-Device-Id: ${ESP_DEVICE_ID}" \
  -H 'Content-Type: application/json' \
  --data "{\"protocol_version\":1,\"world_id\":\"${ESP_WORLD_ID}\",\"device_id\":\"${ESP_DEVICE_ID}\",\"commands\":[{\"command_id\":\"${ESP_COMMAND_ID}\",\"command_type\":\"USE_ITEM\",\"payload\":{\"item_id\":\"clean_water\"}}]}"
```

Confirm exactly one result with matching `command_id` and `status: "accepted"`, then state/revision and inventory/resource effect. Repeat the identical request with the exact same ID and body; confirm ACK is unchanged and the effect is not applied again. Save responses securely with secrets removed.

Reset validation belongs on staging: capture old ID, reset staging world through authorized admin action, GET the new ID, then POST a test command bound to the old ID and verify HTTP 409 `WORLD_MISMATCH` and zero effect. A production reset deletes/reinitializes game state and is not an acceptable smoke test.

## Rollback

- Migration 005 has no down migration. Do not drop `esp_command_receipts`, remove columns/indexes, or restore a pre-migration database while the new server is writing without an owner-approved data reconciliation plan.
- If the new container fails before users resume, stop it and restore the prior image/commit. The schema change is additive and old code does not reference the new table/column, but validate the prior image against a clone first.
- Old firmware/backend do not speak v1. Rolling back the backend requires keeping v1 firmware disconnected or reverting firmware too; otherwise GET parsing/sync fails closed.
- If any production command/reset occurred after deployment, restoring the pre-deploy backup loses those writes. Stop writes, preserve the current DB and logs, and decide whether to restore (accepting data loss) or forward-fix. Never overwrite the only copy.
- If startup migration partially fails, migration runner rolls back that migration transaction. Keep the container stopped, preserve the DB and logs, verify the previous backup, then investigate on a clone. Do not manually edit `schema_migrations` in production.

## Approval boundary

No command in this document has been executed against production. Production backup, deployment (which triggers migration), gameplay smoke command, and any reset each require explicit operator approval. PostgreSQL is not supported by this repository as inspected.
