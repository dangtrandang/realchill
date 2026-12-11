import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import {
  advanceExpeditionBoundary,
  getActiveExpedition,
  getNextExpeditionBoundaryUtcMs,
} from '../engine/expedition.js';
import { appendLedger } from '../engine/ledger.js';
import {
  applyDailyHeartbeat,
  applyIdleScavengerRecovery,
} from '../engine/resource-cycle.js';
import { listHeartbeatEvents } from './game-clock.js';
import { getOrAssignDailyWeather, getWeatherModifiers } from '../engine/weather.js';
import { advanceThreatsHeartbeat } from '../engine/threat-crisis.js';
import { ensureExternalNpcs } from '../engine/npc.js';

export function advanceWorldTo(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  nowUtcMs: number
): void {
  const world = db
    .prepare(
      'SELECT last_advanced_at_utc_ms, last_heartbeat_day, time_scale, world_seed FROM worlds WHERE id = ?'
    )
    .get(worldId) as
    | {
        last_advanced_at_utc_ms: number;
        last_heartbeat_day: string;
        time_scale: number;
        world_seed: string;
      }
    | undefined;
  if (!world) return;

  const effectiveNow = Math.max(world.last_advanced_at_utc_ms, nowUtcMs);
  if (effectiveNow === world.last_advanced_at_utc_ms) return;

  const pendingHeartbeats = listHeartbeatEvents(
    world.last_advanced_at_utc_ms,
    effectiveNow,
    world.last_heartbeat_day,
    world.time_scale,
    config.resources.heartbeat_hour_local,
    config.resources.heartbeat_minute_local
  );
  const multiDayCatchup = pendingHeartbeats.length > 1;
  let hbIdx = 0;
  let cursor = world.last_advanced_at_utc_ms;
  let lastDayKey = world.last_heartbeat_day;

  while (true) {
    const nextHb = pendingHeartbeats[hbIdx];
    const activeExp = getActiveExpedition(db, worldId);
    const nextExpTime = activeExp ? getNextExpeditionBoundaryUtcMs(activeExp) : null;

    const hbTime = nextHb ? nextHb.utcMs : Infinity;
    const expTime = nextExpTime !== null && nextExpTime <= effectiveNow ? nextExpTime : Infinity;
    const nextTime = Math.min(hbTime, expTime);

    if (!Number.isFinite(nextTime) || nextTime > effectiveNow) {
      break;
    }

    if (nextTime > cursor) {
      applyIdleScavengerRecovery(db, config, worldId, nextTime - cursor, world.time_scale);
      cursor = nextTime;
    }

    if (expTime <= hbTime && activeExp) {
      advanceExpeditionBoundary(db, config, worldId, activeExp.id, nextTime);
    } else if (nextHb) {
      const dailyWeather = getOrAssignDailyWeather(db, config, worldId, world.world_seed, nextHb.dayKey, nextHb.utcMs);
      applyDailyHeartbeat(
        db,
        config,
        worldId,
        nextHb.utcMs,
        nextHb.dayKey,
        !multiDayCatchup,
        getWeatherModifiers(dailyWeather)
      );
      advanceThreatsHeartbeat(db, config, worldId, nextHb.dayKey, nextHb.utcMs, world.time_scale);
      ensureExternalNpcs(db, config, worldId, nextHb.dayKey, nextHb.utcMs);
      lastDayKey = nextHb.dayKey;
      hbIdx++;
    }
  }

  if (effectiveNow > cursor) {
    applyIdleScavengerRecovery(db, config, worldId, effectiveNow - cursor, world.time_scale);
  }

  if (multiDayCatchup) {
    const res = db
      .prepare('SELECT water, food, power FROM base_resources WHERE world_id = ?')
      .get(worldId) as { water: number; food: number; power: number };
    const wAfter = db.prepare('SELECT is_hibernating FROM worlds WHERE id = ?').get(worldId) as {
      is_hibernating: number;
    };
    appendLedger(db, {
      worldId,
      eventType: 'OFFLINE_CATCHUP_SUMMARY',
      actorType: 'SYSTEM',
      location: 'base',
      facts: { days_passed: pendingHeartbeats.length, last_day_key: lastDayKey },
      outcome: {
        water: Math.round(res.water),
        food: Math.round(res.food),
        power: Math.round(res.power),
        is_hibernating: Boolean(wAfter.is_hibernating),
      },
      summaryShort: `Tổng kết ${pendingHeartbeats.length} ngày vắng mặt: Nước ${Math.round(res.water)}, Lương ${Math.round(res.food)}, Điện ${Math.round(res.power)}.`,
      occurredAtUtcMs: effectiveNow,
    });
  }

  db.prepare('UPDATE worlds SET last_advanced_at_utc_ms = ? WHERE id = ?').run(
    effectiveNow,
    worldId
  );
}
