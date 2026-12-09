const GMT7_OFFSET_MS = 7 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

export function formatLocalHm(utcMs: number): string {
  const local = new Date(utcMs + GMT7_OFFSET_MS);
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatLocalDate(utcMs: number): string {
  const local = new Date(utcMs + GMT7_OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = String(local.getUTCMonth() + 1).padStart(2, '0');
  const d = String(local.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Trả về ngày game (YYYY-MM-DD GMT+7) ứng với mốc Daily Heartbeat (mặc định 06:00 GMT+7).
 * Nếu trước 06:00 GMT+7 thì thuộc ngày hôm trước.
 */
export function getHeartbeatDayKey(
  utcMs: number,
  heartbeatHourLocal = 6,
  heartbeatMinuteLocal = 0
): string {
  const shiftMs = (heartbeatHourLocal * 60 + heartbeatMinuteLocal) * 60 * 1000;
  return formatLocalDate(utcMs - shiftMs);
}

/**
 * Trả về các mốc UTC ms của Daily Heartbeat nằm trong (fromUtcMs, toUtcMs].
 * Khi timeScale > 1.0 (chế độ test), khoảng cách giữa 2 Heartbeat được rút ngắn theo timeScale
 * từ mốc thực tế cuối cùng, vẫn đảm bảo giữ đúng ngày logic tăng dần.
 */
export function listHeartbeatEvents(
  fromUtcMs: number,
  toUtcMs: number,
  lastHeartbeatDay: string,
  timeScale: number,
  heartbeatHourLocal = 6,
  heartbeatMinuteLocal = 0
): Array<{ utcMs: number; dayKey: string }> {
  if (toUtcMs <= fromUtcMs) return [];

  const scale = Math.max(1, timeScale);
  const effectiveDayMs = DAY_MS / scale;

  if (scale === 1) {
    // Chuẩn 1x: tìm đúng mốc 06:00 GMT+7 kế tiếp sau fromUtcMs
    const events: Array<{ utcMs: number; dayKey: string }> = [];
    const fromLocalMs = fromUtcMs + GMT7_OFFSET_MS;
    const fromLocalDate = new Date(fromLocalMs);
    let candidateLocalMs = Date.UTC(
      fromLocalDate.getUTCFullYear(),
      fromLocalDate.getUTCMonth(),
      fromLocalDate.getUTCDate(),
      heartbeatHourLocal,
      heartbeatMinuteLocal,
      0,
      0
    );
    let candidateUtcMs = candidateLocalMs - GMT7_OFFSET_MS;
    if (candidateUtcMs <= fromUtcMs) {
      candidateUtcMs += DAY_MS;
    }
    while (candidateUtcMs <= toUtcMs) {
      const dayKey = formatLocalDate(candidateUtcMs);
      if (dayKey > lastHeartbeatDay) {
        events.push({ utcMs: candidateUtcMs, dayKey });
      }
      candidateUtcMs += DAY_MS;
    }
    return events;
  }

  // Test mode (timeScale > 1): neo trên lưới cố định theo effectiveDayMs để không bị trôi khi request dày
  const events: Array<{ utcMs: number; dayKey: string }> = [];
  let cursor = Math.floor(fromUtcMs / effectiveDayMs) * effectiveDayMs + effectiveDayMs;
  const dayParts = lastHeartbeatDay.split('-').map(Number);
  let curDateUtc = Date.UTC(dayParts[0] ?? 2026, (dayParts[1] ?? 1) - 1, dayParts[2] ?? 1);
  while (cursor <= toUtcMs) {
    curDateUtc += DAY_MS;
    const nextDate = new Date(curDateUtc);
    const dayKey = `${nextDate.getUTCFullYear()}-${String(nextDate.getUTCMonth() + 1).padStart(2, '0')}-${String(nextDate.getUTCDate()).padStart(2, '0')}`;
    events.push({ utcMs: Math.floor(cursor), dayKey });
    cursor += effectiveDayMs;
  }
  return events;
}
