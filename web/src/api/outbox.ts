import type { EspOutboxCommand } from './types';

export const LS_SNAPSHOT_KEY = 'realchill_esp_sim_snapshot_v1';
export const LS_OUTBOX_KEY = 'realchill_esp_sim_outbox_v1';
export const LS_WIFI_KEY = 'realchill_esp_sim_wifi_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadOutbox(storage: StorageLike): EspOutboxCommand[] {
  try {
    const raw = storage.getItem(LS_OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as EspOutboxCommand[]) : [];
  } catch {
    return [];
  }
}

export function saveOutbox(storage: StorageLike, commands: EspOutboxCommand[]): void {
  storage.setItem(LS_OUTBOX_KEY, JSON.stringify(commands));
}

export function loadWifiFlag(storage: StorageLike): boolean {
  try {
    const raw = storage.getItem(LS_WIFI_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function saveWifiFlag(storage: StorageLike, wifiOn: boolean): void {
  storage.setItem(LS_WIFI_KEY, wifiOn ? 'true' : 'false');
}

export function enqueueOutboxCommand(
  current: EspOutboxCommand[],
  command: Omit<EspOutboxCommand, 'client_seq'>
): EspOutboxCommand[] {
  const maxSeq = current.reduce((m, c) => Math.max(m, c.client_seq), 0);
  return [...current, { ...command, client_seq: maxSeq + 1 }];
}

export async function syncOutbox<T>(
  commands: EspOutboxCommand[],
  syncFn: (cmds: EspOutboxCommand[]) => Promise<T>
): Promise<{ result: T; remaining: EspOutboxCommand[] }> {
  if (commands.length === 0) {
    throw new Error('Outbox rỗng, không có lệnh cần đồng bộ.');
  }
  // Nếu syncFn throw (mất mạng, 5xx, 401), hàm throw nguyên vẹn và không xóa outbox
  const result = await syncFn(commands);
  return { result, remaining: [] };
}
