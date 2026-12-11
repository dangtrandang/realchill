import type { DatabaseSync } from 'node:sqlite';
import type { WeatherCode } from '../config/schemas.js';
import type { GameConfig } from '../config/yaml-loader.js';
import { WEATHER_CODES } from '../config/schemas.js';
import { DeterministicRng } from '../rng/deterministic-rng.js';
import { appendLedger } from './ledger.js';

export interface DailyWeatherRow {
  world_id: string;
  day_key: string;
  weather_code: WeatherCode;
  source: 'RSS_LLM' | 'RSS_KEYWORD' | 'DETERMINISTIC_FALLBACK';
  headline_raw_json: string;
  esp_bulletin: string;
  web_bulletin: string;
  modifiers_json: string;
  created_at_utc_ms: number;
}

export function getOrAssignDailyWeather(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  worldSeed: string,
  dayKey: string,
  nowUtcMs: number
): DailyWeatherRow {
  const existing = db.prepare('SELECT * FROM daily_weather WHERE world_id = ? AND day_key = ?')
    .get(worldId, dayKey) as DailyWeatherRow | undefined;
  if (existing) return existing;

  const rng = DeterministicRng.derive(worldSeed, 'weather', dayKey, 0);
  const weatherCode = rng.pickOne([...WEATHER_CODES]) as WeatherCode;
  const entry = config.phase2.weather[weatherCode]!;
  const row: DailyWeatherRow = {
    world_id: worldId,
    day_key: dayKey,
    weather_code: weatherCode,
    source: 'DETERMINISTIC_FALLBACK',
    headline_raw_json: '[]',
    esp_bulletin: entry.esp_bulletin,
    web_bulletin: entry.web_bulletin,
    modifiers_json: JSON.stringify(entry.modifiers),
    created_at_utc_ms: nowUtcMs,
  };
  db.prepare(`INSERT OR IGNORE INTO daily_weather
    (world_id, day_key, weather_code, source, headline_raw_json, esp_bulletin,
     web_bulletin, modifiers_json, created_at_utc_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.world_id, row.day_key, row.weather_code, row.source, row.headline_raw_json,
      row.esp_bulletin, row.web_bulletin, row.modifiers_json, row.created_at_utc_ms);
  const saved = db.prepare('SELECT * FROM daily_weather WHERE world_id = ? AND day_key = ?')
    .get(worldId, dayKey) as unknown as DailyWeatherRow | undefined;
  if (!saved) throw new Error(`Failed to persist daily weather for ${worldId}/${dayKey}`);
  appendLedger(db, {
    worldId,
    eventType: 'WEATHER_ASSIGNED',
    actorType: 'SYSTEM',
    location: 'base',
    seed: `${worldSeed}:weather:${dayKey}`,
    facts: { day_key: dayKey, weather_code: saved.weather_code, source: saved.source },
    summaryShort: `Thời tiết ${dayKey}: ${config.phase2.weather[saved.weather_code]!.label}.`,
    occurredAtUtcMs: nowUtcMs,
  });
  return saved;
}

export type WeatherModifiers = NonNullable<GameConfig['phase2']['weather'][WeatherCode]>['modifiers'];

export function getWeatherModifiers(row: DailyWeatherRow): WeatherModifiers {
  return JSON.parse(row.modifiers_json) as WeatherModifiers;
}
