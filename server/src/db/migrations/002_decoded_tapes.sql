CREATE TABLE IF NOT EXISTS decoded_tapes (
  world_id          TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  tape_id           TEXT NOT NULL,
  decoded_at_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (world_id, tape_id)
);
