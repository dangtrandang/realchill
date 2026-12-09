PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS worlds (
  id                            TEXT PRIMARY KEY,
  world_seed                    TEXT NOT NULL,
  state_rev                     INTEGER NOT NULL DEFAULT 1,
  created_at_utc_ms             INTEGER NOT NULL,
  last_advanced_at_utc_ms       INTEGER NOT NULL,
  last_heartbeat_day            TEXT NOT NULL,
  time_scale                    REAL NOT NULL DEFAULT 1.0,
  waiting_order_timeout_hours   INTEGER NOT NULL DEFAULT 36,
  is_hibernating                INTEGER NOT NULL DEFAULT 0,
  config_version                TEXT NOT NULL DEFAULT '1.0'
);

CREATE TABLE IF NOT EXISTS base_resources (
  world_id          TEXT PRIMARY KEY REFERENCES worlds(id) ON DELETE CASCADE,
  water             REAL NOT NULL CHECK (water >= 0),
  food              REAL NOT NULL CHECK (food >= 0),
  power             REAL NOT NULL CHECK (power >= 0),
  defense           REAL NOT NULL CHECK (defense >= 0),
  water_max         INTEGER NOT NULL DEFAULT 100,
  food_max          INTEGER NOT NULL DEFAULT 100,
  power_max         INTEGER NOT NULL DEFAULT 100,
  defense_max       INTEGER NOT NULL DEFAULT 40,
  updated_at_utc_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS buildings (
  world_id          TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  building_id       TEXT NOT NULL,
  level             INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 4),
  status            TEXT NOT NULL DEFAULT 'ACTIVE',
  updated_at_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (world_id, building_id)
);

CREATE TABLE IF NOT EXISTS scavengers (
  id                  TEXT PRIMARY KEY,
  world_id            TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  generation_no       INTEGER NOT NULL,
  name                TEXT NOT NULL,
  background_id       TEXT NOT NULL,
  status              TEXT NOT NULL,
  hp                  INTEGER NOT NULL CHECK (hp BETWEEN 0 AND 100),
  stamina             REAL NOT NULL CHECK (stamina BETWEEN 0 AND 100),
  radiation           REAL NOT NULL CHECK (radiation BETWEEN 0 AND 100),
  morale              INTEGER NOT NULL CHECK (morale BETWEEN 0 AND 100),
  weapon_gear_id      TEXT NULL,
  armor_gear_id       TEXT NULL,
  accessory_gear_id   TEXT NULL,
  died_zone_id        TEXT NULL,
  recruited_at_utc_ms INTEGER NULL,
  died_at_utc_ms      INTEGER NULL
);
CREATE INDEX IF NOT EXISTS idx_scavengers_world_status ON scavengers(world_id, status);

CREATE TABLE IF NOT EXISTS zone_unlocks (
  world_id           TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  zone_id            TEXT NOT NULL,
  unlocked_at_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (world_id, zone_id)
);

CREATE TABLE IF NOT EXISTS permanent_unlocks (
  world_id           TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  unlock_key         TEXT NOT NULL,
  unlocked_at_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (world_id, unlock_key)
);

CREATE TABLE IF NOT EXISTS inventory_stacks (
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  item_id  TEXT NOT NULL,
  qty      INTEGER NOT NULL CHECK (qty >= 0),
  PRIMARY KEY (world_id, item_id)
);

CREATE TABLE IF NOT EXISTS gear_items (
  id                TEXT PRIMARY KEY,
  world_id          TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  template_id       TEXT NOT NULL,
  name              TEXT NOT NULL,
  slot              TEXT NOT NULL,
  rarity            TEXT NOT NULL,
  durability        INTEGER NOT NULL CHECK (durability >= 0),
  max_durability    INTEGER NOT NULL CHECK (max_durability > 0),
  affixes_json      TEXT NOT NULL,
  location          TEXT NOT NULL,
  corpse_beacon_id  TEXT NULL,
  roll_seed         TEXT NOT NULL,
  created_at_utc_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gear_world_loc ON gear_items(world_id, location);

CREATE TABLE IF NOT EXISTS corpse_beacons (
  id                 TEXT PRIMARY KEY,
  world_id           TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  scavenger_id       TEXT NOT NULL REFERENCES scavengers(id),
  scavenger_name     TEXT NOT NULL,
  generation_no      INTEGER NOT NULL,
  zone_id            TEXT NOT NULL,
  status             TEXT NOT NULL,
  created_at_utc_ms  INTEGER NOT NULL,
  resolved_at_utc_ms INTEGER NULL
);
CREATE INDEX IF NOT EXISTS idx_beacons_world_status ON corpse_beacons(world_id, status);

CREATE TABLE IF NOT EXISTS expeditions (
  id                            TEXT PRIMARY KEY,
  world_id                      TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  scavenger_id                  TEXT NOT NULL REFERENCES scavengers(id),
  zone_id                       TEXT NOT NULL,
  phase                         TEXT NOT NULL,
  seed                          TEXT NOT NULL,
  total_duration_sec            INTEGER NOT NULL,
  travel_out_sec                INTEGER NOT NULL,
  explore_sec                   INTEGER NOT NULL,
  return_sec                    INTEGER NOT NULL,
  elapsed_active_sec            REAL NOT NULL DEFAULT 0,
  started_at_utc_ms             INTEGER NOT NULL,
  phase_started_at_utc_ms       INTEGER NOT NULL,
  paused_at_utc_ms              INTEGER NULL,
  waiting_order_deadline_utc_ms INTEGER NULL,
  pending_event_json            TEXT NULL,
  chosen_option_id              TEXT NULL,
  staged_loot_json              TEXT NULL,
  summary_json                  TEXT NULL,
  completed_at_utc_ms           INTEGER NULL
);
CREATE INDEX IF NOT EXISTS idx_expeditions_world_phase ON expeditions(world_id, phase);

CREATE TABLE IF NOT EXISTS crises (
  id                 TEXT PRIMARY KEY,
  world_id           TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  threat_system      TEXT NOT NULL,
  cause_chain_key    TEXT NOT NULL,
  severity           INTEGER NOT NULL DEFAULT 1,
  status             TEXT NOT NULL,
  title              TEXT NOT NULL,
  payload_json       TEXT NOT NULL,
  created_at_utc_ms  INTEGER NOT NULL,
  resolved_at_utc_ms INTEGER NULL
);
CREATE INDEX IF NOT EXISTS idx_crises_world_status ON crises(world_id, status);

CREATE TABLE IF NOT EXISTS threat_cooldowns (
  world_id              TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  threat_system         TEXT NOT NULL,
  cooldown_until_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (world_id, threat_system)
);

CREATE TABLE IF NOT EXISTS event_ledger (
  seq                INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id           TEXT NOT NULL UNIQUE,
  world_id           TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  event_type         TEXT NOT NULL,
  actor_type         TEXT NOT NULL,
  actor_id           TEXT NULL,
  location           TEXT NOT NULL,
  seed               TEXT NULL,
  preconditions_json TEXT NOT NULL DEFAULT '{}',
  facts_json         TEXT NOT NULL DEFAULT '{}',
  outcome_json       TEXT NOT NULL DEFAULT '{}',
  consequences_json  TEXT NOT NULL DEFAULT '{}',
  summary_short      TEXT NOT NULL,
  occurred_at_utc_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_world_seq ON event_ledger(world_id, seq DESC);

CREATE TABLE IF NOT EXISTS command_idempotency (
  world_id            TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  idempotency_key     TEXT NOT NULL,
  device_id           TEXT NOT NULL,
  client_seq          INTEGER NULL,
  command_type        TEXT NOT NULL,
  status              TEXT NOT NULL,
  result_json         TEXT NOT NULL,
  resulting_state_rev INTEGER NOT NULL,
  created_at_utc_ms   INTEGER NOT NULL,
  PRIMARY KEY (world_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS device_sessions (
  device_id           TEXT PRIMARY KEY,
  world_id            TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  device_type         TEXT NOT NULL,
  last_seen_at_utc_ms INTEGER NOT NULL,
  last_state_rev      INTEGER NOT NULL,
  last_ip             TEXT NULL
);

CREATE TABLE IF NOT EXISTS web_sessions (
  session_id_hash   TEXT PRIMARY KEY,
  world_id          TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  created_at_utc_ms INTEGER NOT NULL,
  expires_at_utc_ms INTEGER NOT NULL,
  revoked_at_utc_ms INTEGER NULL,
  user_agent        TEXT NULL
);

CREATE TABLE IF NOT EXISTS device_tokens (
  id                  TEXT PRIMARY KEY,
  world_id            TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  device_id           TEXT NOT NULL,
  device_type         TEXT NOT NULL,
  label               TEXT NOT NULL,
  token_hash          TEXT NOT NULL UNIQUE,
  created_at_utc_ms   INTEGER NOT NULL,
  last_used_at_utc_ms INTEGER NULL,
  revoked_at_utc_ms   INTEGER NULL
);
CREATE INDEX IF NOT EXISTS idx_device_tokens_active ON device_tokens(world_id, revoked_at_utc_ms);
