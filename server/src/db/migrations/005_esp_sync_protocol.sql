PRAGMA foreign_keys = ON;

-- Preserve terminal command receipts across world resets. This journal is intentionally
-- independent of worlds so a retry from an old world can never execute in the new one.
CREATE TABLE IF NOT EXISTS esp_command_receipts (
  device_id TEXT NOT NULL CHECK (length(device_id) BETWEEN 1 AND 100),
  command_id TEXT NOT NULL CHECK (length(command_id) BETWEEN 1 AND 160),
  world_id TEXT NOT NULL,
  command_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  status TEXT NOT NULL CHECK (status IN ('accepted', 'rejected')),
  reason TEXT NULL,
  message TEXT NULL,
  resulting_revision INTEGER NOT NULL,
  result_json TEXT NOT NULL,
  created_at_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (device_id, command_id)
);

CREATE INDEX IF NOT EXISTS idx_esp_command_receipts_created
  ON esp_command_receipts(created_at_utc_ms);

-- Keep the internal gameplay key (`default`) stable for existing APIs while
-- assigning ESP clients a new opaque identity whenever an explicitly confirmed
-- reset occurs. The default backfill preserves the current single-world install.
ALTER TABLE worlds ADD COLUMN protocol_world_id TEXT NOT NULL DEFAULT 'default';
-- Avoid duplicate default identities if a pre-existing installation contains more than one world.
UPDATE worlds SET protocol_world_id = id WHERE id <> 'default';
CREATE UNIQUE INDEX IF NOT EXISTS idx_worlds_protocol_world_id
  ON worlds(protocol_world_id);

-- The synchronous game engine has no durable worker queue. A protocol-v1 sync
-- therefore never invents `pending`; only committed accepted/rejected receipts
-- are stored. This table intentionally has no FK to worlds so reset cannot erase
-- retry evidence.
