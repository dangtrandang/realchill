-- 003_phase2.sql: Bổ sung nền tảng dữ liệu Phase 2 (tương thích ngược hoàn toàn với 001 & 002)
PRAGMA foreign_keys = ON;

-- 1. Tách riêng tình trạng hỏng/nhiễm bẩn khỏi buildings.status (ACTIVE | PAUSED_HIBERNATION)
ALTER TABLE buildings ADD COLUMN condition TEXT NOT NULL DEFAULT 'INTACT'
  CHECK (condition IN ('INTACT', 'DAMAGED', 'CONTAMINATED'));

-- 2. Mở rộng cấu hình thế giới cho Weather RSS & LLM (mặc định TẮT cả hai)
ALTER TABLE worlds ADD COLUMN rss_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worlds ADD COLUMN llm_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worlds ADD COLUMN rss_feeds_json TEXT NOT NULL DEFAULT '[]';

-- 3. Bổ sung mốc soft_deadline 36h cho roaming_raiders (mất ưu đãi - không auto-fail)
ALTER TABLE crises ADD COLUMN soft_deadline_utc_ms INTEGER NULL;

-- 4. Trạng thái áp lực 3 hệ đe dọa (Threat Engine + Hàng đợi đóng băng 2/2)
CREATE TABLE IF NOT EXISTS threat_states (
  world_id                TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  threat_system           TEXT NOT NULL CHECK (threat_system IN ('mutant_beast', 'mutant_flora', 'roaming_raiders')),
  state                   TEXT NOT NULL DEFAULT 'DORMANT',
  pressure                REAL NOT NULL DEFAULT 0 CHECK (pressure >= 0 AND pressure <= 150),
  severity                INTEGER NOT NULL DEFAULT 1 CHECK (severity BETWEEN 1 AND 3),
  cause_chain_key         TEXT NULL,
  prepared_mitigation_pct INTEGER NOT NULL DEFAULT 0 CHECK (prepared_mitigation_pct BETWEEN 0 AND 60),
  last_cause_source       TEXT NULL,
  updated_at_utc_ms       INTEGER NOT NULL,
  PRIMARY KEY (world_id, threat_system)
);

-- 5. Lịch sử Dấu hiệu Cảnh báo (Foreshadowing Chain — không bao giờ tạo ngược)
CREATE TABLE IF NOT EXISTS foreshadowing_clues (
  id                 TEXT PRIMARY KEY,
  world_id           TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  threat_system      TEXT NOT NULL CHECK (threat_system IN ('mutant_beast', 'mutant_flora', 'roaming_raiders')),
  cause_chain_key    TEXT NOT NULL,
  stage              INTEGER NOT NULL CHECK (stage IN (1, 2)),
  title              TEXT NOT NULL,
  detail             TEXT NOT NULL,
  mitigated          INTEGER NOT NULL DEFAULT 0,
  ledger_seq         INTEGER NULL,
  occurred_at_utc_ms INTEGER NOT NULL,
  UNIQUE (world_id, threat_system, cause_chain_key, stage)
);
CREATE INDEX IF NOT EXISTS idx_clues_world_chain ON foreshadowing_clues(world_id, cause_chain_key);

-- 6. Thời tiết Hằng ngày & Lịch sử RSS (12 mã khóa cứng)
CREATE TABLE IF NOT EXISTS daily_weather (
  world_id          TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  day_key           TEXT NOT NULL,
  weather_code      TEXT NOT NULL,
  source            TEXT NOT NULL,
  headline_raw_json TEXT NOT NULL DEFAULT '[]',
  esp_bulletin      TEXT NOT NULL,
  web_bulletin      TEXT NOT NULL,
  modifiers_json    TEXT NOT NULL,
  created_at_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (world_id, day_key)
);

-- 7. Bốn NPC Bên ngoài có Trí nhớ Bền vững
CREATE TABLE IF NOT EXISTS external_npcs (
  world_id            TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  npc_id              TEXT NOT NULL,
  trust_score         INTEGER NOT NULL DEFAULT 0 CHECK (trust_score BETWEEN -100 AND 100),
  attitude            TEXT NOT NULL DEFAULT 'NEUTRAL',
  current_zone_id     TEXT NOT NULL,
  rotation_day_key    TEXT NOT NULL,
  flags_json          TEXT NOT NULL DEFAULT '[]',
  memory_summary_json TEXT NOT NULL DEFAULT '[]',
  last_traded_day_key TEXT NULL,
  updated_at_utc_ms   INTEGER NOT NULL,
  PRIMARY KEY (world_id, npc_id)
);

-- 8. Két Sắt Mù (Blind Vault — ẩn nội dung chưa mở khỏi Admin list)
CREATE TABLE IF NOT EXISTS blind_vault_entries (
  id                   TEXT PRIMARY KEY,
  world_id             TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  kind                 TEXT NOT NULL CHECK (kind IN ('vault_encounter', 'vault_radio_signal', 'vault_lore_fragment')),
  min_tier             INTEGER NOT NULL CHECK (min_tier BETWEEN 1 AND 4),
  max_tier             INTEGER NOT NULL CHECK (max_tier BETWEEN 1 AND 4),
  status               TEXT NOT NULL DEFAULT 'SEALED',
  source               TEXT NOT NULL,
  payload_json         TEXT NOT NULL,
  discovered_in_exp_id TEXT NULL,
  created_at_utc_ms    INTEGER NOT NULL,
  resolved_at_utc_ms   INTEGER NULL
);
CREATE INDEX IF NOT EXISTS idx_vault_world_status ON blind_vault_entries(world_id, status, min_tier);

-- 9. Cache văn bản Pre-generate (tránh lặp LLM call lúc offline/retry)
CREATE TABLE IF NOT EXISTS narration_cache (
  cache_key         TEXT PRIMARY KEY,
  world_id          TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  scope             TEXT NOT NULL,
  payload_json      TEXT NOT NULL,
  created_at_utc_ms INTEGER NOT NULL
);
