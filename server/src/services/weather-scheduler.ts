import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import { withGameplayTx } from '../db/client.js';
import { getHeartbeatDayKey } from '../clock/game-clock.js';
import { assignWeatherFromHeadlines, fetchRssHeadlines } from './weather-ingest.js';

const GMT7_OFFSET_MS = 7 * 60 * 60 * 1000;
const INGEST_LEAD_MS = 60_000;

function nextHeartbeatUtc(now: number, hour: number, minute: number): number {
  const local = new Date(now + GMT7_OFFSET_MS);
  let target = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour, minute) - GMT7_OFFSET_MS;
  if (target <= now) target += 24 * 60 * 60 * 1000;
  return target;
}

export function startWeatherScheduler(db: DatabaseSync, config: GameConfig): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = () => {
    if (stopped) return;
    const now = Date.now();
    const heartbeat = nextHeartbeatUtc(now, config.resources.heartbeat_hour_local, config.resources.heartbeat_minute_local);
    const runAt = Math.max(now + 1000, heartbeat - INGEST_LEAD_MS);
    timer = setTimeout(() => {
      void ingestBeforeHeartbeat(heartbeat)
        .catch((error: unknown) => {
          // RSS is an optional side-channel; failures must never stop world heartbeats.
          console.error('[weather-scheduler] ingest failed:', error);
        })
        .finally(schedule);
    }, runAt - now);
    timer.unref?.();
  };

  const ingestBeforeHeartbeat = async (heartbeatUtcMs: number) => {
    const world = db.prepare("SELECT world_seed, rss_enabled, rss_feeds_json FROM worlds WHERE id = 'default'")
      .get() as { world_seed: string; rss_enabled: number; rss_feeds_json: string } | undefined;
    if (!world || !world.rss_enabled) return;
    let feeds: string[] = [];
    try { feeds = JSON.parse(world.rss_feeds_json) as string[]; } catch { return; }
    if (!feeds.length) return;
    const headlines = await fetchRssHeadlines(feeds);
    if (stopped) return;
    const dayKey = getHeartbeatDayKey(heartbeatUtcMs + 1, config.resources.heartbeat_hour_local, config.resources.heartbeat_minute_local);
    withGameplayTx(db, 'default', () => {
      assignWeatherFromHeadlines(db, config, 'default', world.world_seed, dayKey, headlines, Date.now());
    });
  };

  schedule();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
