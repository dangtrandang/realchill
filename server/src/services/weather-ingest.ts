import type { DatabaseSync } from 'node:sqlite';
import type { WeatherCode } from '../config/schemas.js';
import type { GameConfig } from '../config/yaml-loader.js';
import { WEATHER_CODES } from '../config/schemas.js';
import { DeterministicRng } from '../rng/deterministic-rng.js';
import { appendLedger } from '../engine/ledger.js';

const MAX_FEEDS = 3;
const MAX_BYTES = 256 * 1024;
const MAX_HEADLINES = 5;
const FETCH_TIMEOUT_MS = 8_000;

function decodeXml(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ').trim().slice(0, 160);
}

export async function fetchRssHeadlines(feeds: string[]): Promise<string[]> {
  const headlines: string[] = [];
  for (const url of feeds.slice(0, MAX_FEEDS)) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { accept: 'application/rss+xml, application/xml, text/xml' } });
      if (!response.ok) continue;
      const reader = response.body?.getReader();
      if (!reader) continue;
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      while (bytes < MAX_BYTES) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > MAX_BYTES) { await reader.cancel(); break; }
        chunks.push(part.value);
      }
      const xml = new TextDecoder().decode(Buffer.concat(chunks));
      for (const match of xml.matchAll(/<(?:title)\b[^>]*>([\s\S]*?)<\/title\s*>/gi)) {
        const title = decodeXml(match[1] ?? '');
        if (title && !headlines.includes(title)) headlines.push(title);
        if (headlines.length >= MAX_HEADLINES) break;
      }
    } catch {
      // Each feed fails independently; deterministic weather remains available.
    }
    if (headlines.length >= MAX_HEADLINES) break;
  }
  return headlines.slice(0, MAX_HEADLINES);
}

function classifyKeywords(config: GameConfig, headlines: string[], worldSeed: string, dayKey: string): WeatherCode {
  const corpus = headlines.join(' ').toLocaleLowerCase();
  const scores = WEATHER_CODES.map((code) => ({
    code,
    score: config.phase2.weather[code]!.keywords.reduce((sum, keyword) => sum + (corpus.includes(keyword.toLocaleLowerCase()) ? 1 : 0), 0),
  }));
  const max = Math.max(...scores.map((x) => x.score));
  if (max <= 0) return DeterministicRng.derive(worldSeed, 'weather', dayKey, 0).pickOne([...WEATHER_CODES]);
  const ties = scores.filter((x) => x.score === max).map((x) => x.code);
  return DeterministicRng.derive(worldSeed, 'weather-keyword', dayKey, 0).pickOne(ties);
}

export function assignWeatherFromHeadlines(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  worldSeed: string,
  dayKey: string,
  headlines: string[],
  nowUtcMs: number
): { assigned: boolean; weather_code: WeatherCode; source: string; headlines: string[] } {

  const existing = db.prepare('SELECT weather_code, source FROM daily_weather WHERE world_id = ? AND day_key = ?')
    .get(worldId, dayKey) as { weather_code: WeatherCode; source: string } | undefined;
  if (existing) return { assigned: false, ...existing, headlines };
  const weatherCode = headlines.length
    ? classifyKeywords(config, headlines, worldSeed, dayKey)
    : DeterministicRng.derive(worldSeed, 'weather', dayKey, 0).pickOne([...WEATHER_CODES]);
  const entry = config.phase2.weather[weatherCode]!;
  const source = headlines.length ? 'RSS_KEYWORD' : 'DETERMINISTIC_FALLBACK';
  const result = db.prepare(`INSERT OR IGNORE INTO daily_weather
    (world_id, day_key, weather_code, source, headline_raw_json, esp_bulletin,
     web_bulletin, modifiers_json, created_at_utc_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(worldId, dayKey, weatherCode, source, JSON.stringify(headlines), entry.esp_bulletin, entry.web_bulletin, JSON.stringify(entry.modifiers), nowUtcMs);
  if (Number(result.changes) > 0) {
    appendLedger(db, {
      worldId, eventType: 'WEATHER_ASSIGNED', actorType: 'SYSTEM', location: 'base',
      seed: `${worldSeed}:weather:${dayKey}`,
      facts: { day_key: dayKey, weather_code: weatherCode, source, headlines },
      summaryShort: `Thời tiết ${dayKey}: ${entry.label}.`, occurredAtUtcMs: nowUtcMs,
    });
  }
  return { assigned: Number(result.changes) > 0, weather_code: weatherCode, source, headlines };
}


export async function ingestWeatherRss(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  worldSeed: string,
  dayKey: string,
  feeds: string[],
  nowUtcMs: number
): Promise<{ assigned: boolean; weather_code: WeatherCode; source: string; headlines: string[] }> {
  const headlines = await fetchRssHeadlines(feeds);
  return assignWeatherFromHeadlines(db, config, worldId, worldSeed, dayKey, headlines, nowUtcMs);
}
