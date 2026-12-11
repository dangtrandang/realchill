-- 006_roster_reserve_candidate.sql
-- Add one recruitable reserve to existing worlds that have an active Scavenger but no candidates.
-- Additive only: preserves all existing characters, gear, expeditions, and world resources.
INSERT INTO scavengers (
  id, world_id, generation_no, name, background_id, status,
  hp, stamina, radiation, morale
)
SELECT
  'reserve_' || active.world_id,
  active.world_id,
  active.generation_no + 1,
  'Dự bị Trạm 09',
  active.background_id,
  'CANDIDATE',
  100, 100, 0, 75
FROM (
  SELECT s.world_id, s.generation_no, s.background_id
  FROM scavengers s
  WHERE s.status IN ('IDLE', 'ON_EXPEDITION')
    AND s.generation_no = (
      SELECT MAX(s2.generation_no) FROM scavengers s2
      WHERE s2.world_id = s.world_id AND s2.status IN ('IDLE', 'ON_EXPEDITION')
    )
) AS active
WHERE NOT EXISTS (
  SELECT 1 FROM scavengers c
  WHERE c.world_id = active.world_id AND c.status = 'CANDIDATE'
);

-- Keep revision monotonic when an existing world gains this new visible reserve row.
UPDATE worlds
SET state_rev = state_rev + 1
WHERE EXISTS (
  SELECT 1 FROM scavengers s
  WHERE s.world_id = worlds.id AND s.id = 'reserve_' || worlds.id
);
