# Realchill VPS Source of Truth (implementation snapshot)

Status: documents the backend behavior and contract currently implemented in this repository. Phase 2 systems listed as dormant are not gameplay promises. This document does not certify the production VPS database or deployed image.

## Authority and persistence

SQLite (`node:sqlite`, WAL) is the persistent authority. Server-side engine modules validate and mutate gameplay; clients submit commands and must not submit replacement state. The schema is defined by migrations `001` through `007` in `server/src/db/migrations`; migrations run automatically on application startup. Phase 2 additions `006` (roster reserve candidate) and `007` (LLM provider config) are additive. Back up the SQLite database before updating; do not reset world. This snapshot documents repository code only and does not certify production VPS state.

World key `default` is the internal singleton. `worlds.protocol_world_id` is the opaque ESP identity and changes on explicit reset. Reset is owner-only and destructive to world rows; device tokens and web sessions are preserved by current bootstrap logic. Character state is held in `scavengers`; active characters are rows in `IDLE` or `ON_EXPEDITION`, and dispatch may identify the selected `IDLE` character. A fresh world has a deterministic reserve candidate; migration 006 adds one to existing worlds that have an active Scavenger but no candidate. Death marks the dispatched row `DEAD`, creates a corpse beacon, moves equipped gear there, and ensures a candidate pool. Recruiting a candidate adds starter gear without deleting other candidates.

## State and rules

Canonical game state is stored in relational tables, with content/rules in validated YAML under `content/world`. Main mutation/rule modules:

- `engine/bootstrap.ts`: bootstrap/reset.
- `engine/expedition.ts`: expedition phases, event generation/reply, loot, death, beacon and claim.
- `engine/craft.ts`: item use, gear, craft, upgrade, unlock and recruit.
- `engine/resource-cycle.ts` and `clock/catchup.ts`: heartbeat, passive recovery and timed boundaries.
- `engine/gear.ts`: gear rolls, bonus aggregation and durability.
- `api/state-view.ts`: core and ESP projections; it does not own game rules.

`GET /api/v1/world/state` retains legacy `scavenger` and adds `scavengers[]` containing non-dead roster members (including candidates) for Web selection. It also returns Phase 2 projection fields when present: `weather`, `crises[]`, `threat_states[]`, `foreshadowing[]`, `external_npcs[]`, and `blind_vault_progress[]` (counts only). Active expedition pending events may include `BLIND_VAULT` and `EXTERNAL_NPC`; sealed Vault payloads are not part of stats/state projections. ESP `state.scav` remains the legacy single-character projection; no firmware change is required by this roster extension. `DISPATCH_EXPEDITION` accepts existing `zone_id` plus optional `scavenger_id`; omitted IDs retain legacy server selection.

The ESP state builder must not silently trim core state. No fixed 3,584-byte cap is part of the API. Payload size remains dependent on the current world/config and requires measurement against the actual device buffer before firmware integration. Actions are UI affordances, not authorization; each command is validated again by the server.

## Time and revision

Gameplay time advances lazily during state reads, command handling, and admin setting changes. Heartbeat defaults are loaded from validated resource config; local display/game day is GMT+7. Expedition boundaries and heartbeat events are processed chronologically by `advanceWorldTo`; `time_scale` affects game duration and timeout conversion.

`state_rev` increments once per transaction when rows in the explicit gameplay snapshot change; session/last-seen and command receipt/idempotency writes are excluded. The snapshot currently includes worlds (excluding `state_rev` and `last_advanced_at_utc_ms`), resources, buildings, scavengers, unlocks, inventory, gear, corpse beacons, expeditions, crises, threat cooldowns, ledger, decoded tapes, and the dormant Phase 2 state tables. It is evaluated by `withGameplayTx` around ESP/core state reads, command execution, settings and test encounter routes. Bootstrap/reset initializes a new world at revision 1.

**API route scope (verified):** Gameplay-changing API paths use `withGameplayTx`: `GET /api/v1/world/state`, command execution (`POST /api/v1/commands`, `/commands/batch` through their command-handler wrappers), ESP state/sync (including world-mismatch catch-up), admin settings, admin test encounter, and admin bootstrap/reset. The `withTx` calls remaining in core command routes only build the post-command read projection; admin device-token/session management writes authentication/operational tables, not gameplay. Direct engine mutator calls remain outside this route guarantee. Snapshot membership is manually maintained; schema additions require review.

## ESP API v1

### Authentication and identity

`GET /api/v1/esp/state` and `POST /api/v1/esp/sync` require `Authorization: Bearer <device-token>`. Tokens are generated by the server, only their SHA-256 hash is persisted, and revoked tokens fail authentication. Device identity derives from the authenticated token record. Optional `X-Device-Id` must match that identity; mismatch returns HTTP 400 `ERR_DEVICE_ID_MISMATCH`. Web owner sessions use fixed `web-owner`; a different supplied identity is rejected. Web batch command context derives from the owner principal, not a request-body identity.

### Get state

`GET /api/v1/esp/state` has no query parameters. HTTP 200 returns `{ protocol_version: 1, world_id, revision, state }`. A successful GET may advance game time and therefore change state/revision; session last-seen alone does not.

### Sync request

`POST /api/v1/esp/sync` JSON envelope:

```json
{
  "protocol_version": 1,
  "world_id": "opaque-id-from-state",
  "commands": [
    { "command_id": "stable-client-id", "command_type": "USE_ITEM", "payload": { "item_id": "clean_water" } }
  ]
}
```

`device_id` in request schema is optional for compatibility and, if supplied, must equal the authenticated identity. Each batch has 1–25 unique command IDs. `client_seq` is optional and not the deduplication key. Supported command types are defined by `server/src/commands/command-types.ts`: Phase 1 `DISPATCH_EXPEDITION(zone_id,scavenger_id?)`, `CLAIM_EXPEDITION(expedition_id)`, `RECRUIT_SCAVENGER(candidate_id)`, `REPLY_EVENT(expedition_id,event_id,choice_id)`, `USE_ITEM(item_id)`, `EQUIP_GEAR(gear_id)`, `UNEQUIP_GEAR(slot)`, `REPAIR_GEAR(gear_id,method?)`, `CRAFT_ITEM(recipe_id)`, `UPGRADE_BUILDING(building_id)`, `UNLOCK_ZONE(zone_id)`; plus experimental Phase 2 `MITIGATE_THREAT(threat_system)`, `RESOLVE_CRISIS(crisis_id,tactic)`, `FORTIFY_BASE`, `REPAIR_BUILDING(building_id)`, `NPC_TRADE(npc_id,offer_id)`.

Supported commands include Phase 1 commands and the in-progress Phase 2 commands `MITIGATE_THREAT(threat_system)`, `RESOLVE_CRISIS(crisis_id,tactic)`, `FORTIFY_BASE`, `REPAIR_BUILDING(building_id)`, and `NPC_TRADE(npc_id,offer_id)`. Admin LLM routes are owner-only: `GET/PATCH /api/v1/admin/llm`, `POST /api/v1/admin/llm/models`, `POST /api/v1/admin/llm/test`; the API key is never returned and is encrypted at rest. Provider calls require HTTPS and a publicly resolved hostname; the server rejects non-public DNS results, pins the verified address, and rejects redirects. `GET /api/v1/esp/state` may include `pending_crisis` while an unresolved crisis exists. These Phase 2 paths are available for testing but are not a claim of milestone completion.

### Idempotency and retries

Receipts are keyed by authenticated `device_id` and `command_id`; they persist accepted/rejected results and a payload hash. Retry after timeout/5xx with identical command ID and identical body. A matching receipt returns the stored result without reapplying the action. Reusing an ID with another world/type/payload returns rejected `IDEMPOTENCY_CONFLICT`. IDs must remain stable across device restart for an unresolved outbox entry; backend correctness cannot ensure client persistence.

### Event lifecycle

Encounter/beacon is created server-side at expedition travel-out boundary. It becomes actionable at the exploration midpoint (`WAITING_ORDER`). Reply requires matching expedition, pending event ID, and a server-provided choice ID. For a positive waiting timeout, catch-up processes the deadline boundary when `nowUtcMs >= deadline`, moving the expedition to `RETURNING` with `SAFE_RETREAT_TIMEOUT`; timeout `0` stores no deadline and does not expire. Sync advances the world before opening each command savepoint, so a due timeout is committed even when the subsequently submitted reply is rejected. `replyExpeditionEvent` independently rejects an expired positive deadline for direct callers; those callers must run catch-up in the same outer transaction before invoking it if they need the timeout transition persisted. A command retry with the same accepted ID returns its stored receipt and does not execute the reply again.

## HTTP errors and retry guidance

- `400 ERR_INVALID_PAYLOAD`: malformed envelope/command schema; correct client request, do not retry unchanged.
- `400 ERR_DEVICE_ID_MISMATCH`: identity header/body disagrees with authenticated identity; correct client identity.
- `401 ERR_UNAUTHORIZED`: missing/invalid/revoked credential; provision a valid token.
- `403 ERR_FORBIDDEN`: authenticated principal lacks permission; do not retry as device.
- `409 WORLD_MISMATCH`: old protocol world identity; fetch current state and reconcile locally; never replay old-world command against new world.
- `200` with rejected ACK: valid command shape but gameplay rule rejected it, or idempotency conflict; inspect reason. Same rejected receipt is final for that command ID.
- Timeout, connection failure or `5xx`: outcome may be unknown; retry exact command ID and payload.

Domain failures use `DomainError` codes from engine and the global error handler. HTTP 404 may identify unknown resources/routes; 500 `ERR_INTERNAL` indicates server failure. Error response bodies are `{ error: { code, message, ... } }`; not every domain error is an ESP per-command ACK (request parsing errors remain HTTP-level).

## Gameplay live vs dormant

Live through current gameplay/API code: solo world, resources/buildings, scavenger lifecycle and selectable roster, expeditions and P1 encounters, inventory/items, gear, crafting, zone unlocks, story tapes, heartbeat/catch-up, and god mode. The test build also wires part of Phase 2: weather deterministic/modifiers and RSS admin refresh; threat/crisis pressure and commands; crisis resolution/maintenance; External NPC encounters/trade; Blind Vault discovery/admin counters/generation; LLM provider settings; and corresponding partial Web views/actions. These Phase 2 flows remain experimental and require VPS gameplay testing; the full M2–M6 designs are not complete or accepted. New state fields include `weather`, `crises`, `threat_states`, `foreshadowing`, `external_npcs`, and `blind_vault_progress`; ESP adds `pending_crisis` while preserving the prior payload fields. Firmware was not changed.

Not implemented: battery-cell-to-power conversion (awaiting balance approval), resident-based recruitment/population and outsider intake (Giai đoạn 3).

## Known contract gaps

1. The backend does not enforce HTTPS itself; TLS termination/deployment configuration must be verified separately.
2. Production image, database schema/migration ledger, and actual payload sizes are not verified here.
3. Revision is verified at the gameplay API route boundary and transaction snapshot level, but direct engine calls are not automatically guarded; snapshot membership remains manual.
4. ESP sync idempotency is verified end-to-end for an accepted `REPLY_EVENT`: replay returns the same ACK/revision and leaves expedition, scavenger, and reply-ledger state unchanged. The large payload fixture verifies all seeded inventory stacks, equipped gear presence, reply action, full pending-event pages/choices, and `inbox_truncated` with >5 and exactly 5 entries.
5. Static response schema validation and explicit maximum request-body byte limit are not yet established.
6. Current integration tests and client simulator are not firmware tests; no firmware source is in this repository.
