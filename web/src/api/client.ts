import type {
  CommandResult,
  ContentMeta,
  CoreWorldState,
  DeviceSessionItem,
  DeviceTokenItem,
  EspOutboxCommand,
  EspStatePayload,
  LedgerItem,
} from './types';

let webSeqCounter = 0;

export function nextIdempotencyKey(prefix = 'web'): string {
  webSeqCounter += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}:${Date.now()}:${webSeqCounter}:${rand}`;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function apiRequest<T>(
  url: string,
  options: RequestInit & { bearerToken?: string; deviceId?: string; deviceType?: string } = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Device-Id', options.deviceId ?? 'web-owner');
  headers.set('X-Device-Type', options.deviceType ?? 'WEB');
  if (options.bearerToken) {
    headers.set('Authorization', `Bearer ${options.bearerToken}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: options.bearerToken ? 'omit' : 'include',
  });

  const text = await res.text();
  const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    const errObj = parsed.error as { code?: string; message?: string } | undefined;
    throw new ApiError(
      errObj?.code ?? 'ERR_HTTP',
      errObj?.message ?? `HTTP ${res.status}`,
      res.status
    );
  }
  return parsed as T;
}

export async function authMe(): Promise<{ authenticated: boolean }> {
  try {
    await apiRequest('/api/v1/auth/me');
    return { authenticated: true };
  } catch {
    return { authenticated: false };
  }
}

export async function authLogin(password: string): Promise<void> {
  await apiRequest('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export async function authLogout(): Promise<void> {
  await apiRequest('/api/v1/auth/logout', { method: 'POST' });
}

export async function getContentMeta(): Promise<ContentMeta> {
  return apiRequest<ContentMeta>('/api/v1/content/meta');
}

export async function getWorldState(): Promise<CoreWorldState> {
  return apiRequest<CoreWorldState>('/api/v1/world/state');
}

export async function sendCommand(
  command_type: string,
  payload: Record<string, unknown>
): Promise<{ command_result: CommandResult; state: CoreWorldState }> {
  return apiRequest('/api/v1/commands', {
    method: 'POST',
    body: JSON.stringify({
      idempotency_key: nextIdempotencyKey('web'),
      command_type,
      payload,
    }),
  });
}

export async function getLedger(beforeSeq?: number, limit = 30): Promise<{ items: LedgerItem[] }> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (beforeSeq !== undefined) params.set('before_seq', String(beforeSeq));
  return apiRequest(`/api/v1/ledger?${params.toString()}`);
}

export async function adminGetRssSettings(): Promise<{ enabled: boolean; feeds: string[] }> {
  return apiRequest('/api/v1/admin/rss');
}

export async function adminGetBlindVaultStats(): Promise<{ stats: Array<{ kind: string; status: string; count: number }> }> {
  return apiRequest('/api/v1/admin/blind-vault/stats');
}

export async function adminGenerateBlindVault(tier: number): Promise<{ ok: boolean; tier: number }> {
  return apiRequest('/api/v1/admin/blind-vault/generate', { method: 'POST', body: JSON.stringify({ tier }) });
}

export async function adminGetLlmSettings(): Promise<{ enabled: boolean; base_url: string; model: string; api_key_configured: boolean }> {
  return apiRequest('/api/v1/admin/llm');
}

export async function adminFetchLlmModels(body: { base_url?: string; api_key?: string }): Promise<{ models: string[] }> {
  return apiRequest('/api/v1/admin/llm/models', { method: 'POST', body: JSON.stringify(body) });
}

export async function adminTestLlm(body: { base_url?: string; api_key?: string; model?: string }): Promise<{ ok: boolean; message: string }> {
  return apiRequest('/api/v1/admin/llm/test', { method: 'POST', body: JSON.stringify(body) });
}

export async function adminUpdateLlm(body: { enabled: boolean; base_url: string; model: string; api_key?: string }): Promise<void> {
  await apiRequest('/api/v1/admin/llm', { method: 'PATCH', body: JSON.stringify(body) });
}

export async function adminUpdateRssSettings(body: { enabled: boolean; feeds: string[] }): Promise<void> {
  await apiRequest('/api/v1/admin/rss', { method: 'PATCH', body: JSON.stringify(body) });
}

export async function adminRefreshWeather(): Promise<{ ok: boolean; day_key: string; assigned: boolean; weather_code: string; source: string; headlines: string[] }> {
  return apiRequest('/api/v1/admin/weather/refresh', { method: 'POST', body: JSON.stringify({}) });
}

export async function adminUpdateSettings(body: {
  time_scale?: number;
  god_mode?: boolean;
  waiting_order_timeout_hours?: 0 | 12 | 24 | 36;
}): Promise<{ settings: { time_scale: number; waiting_order_timeout_hours: number; god_mode: number } }> {
  return apiRequest('/api/v1/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function adminTriggerTestEncounter(encounter_id?: string): Promise<{ ok: boolean; expedition_id: string; event_title: string }> {
  return apiRequest('/api/v1/admin/test-encounter', {
    method: 'POST',
    body: JSON.stringify({ encounter_id }),
  });
}

export async function adminBootstrap(body: {
  world_seed?: string;
  confirm_reset: boolean;
}): Promise<{ ok: boolean; worldSeed: string }> {
  return apiRequest('/api/v1/admin/bootstrap', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function adminGetDevices(): Promise<{ devices: DeviceSessionItem[] }> {
  return apiRequest('/api/v1/admin/devices');
}

export async function adminGetDeviceTokens(): Promise<{ tokens: DeviceTokenItem[] }> {
  return apiRequest('/api/v1/admin/device-tokens');
}

export async function adminCreateDeviceToken(body: {
  device_id: string;
  device_type: 'ESP32' | 'ANDROID';
  label: string;
}): Promise<{ id: string; device_id: string; device_type: string; label: string; token: string }> {
  return apiRequest('/api/v1/admin/device-tokens', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function adminRevokeDeviceToken(id: string): Promise<void> {
  await apiRequest(`/api/v1/admin/device-tokens/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function espGetState(opts: {
  bearerToken?: string;
  deviceId?: string;
}): Promise<{ payload: EspStatePayload; bytes: number; latencyMs: number; rawJson: string }> {
  const t0 = performance.now();
  const headers = new Headers();
  headers.set('X-Device-Id', opts.deviceId || 'esp32-sim-01');
  headers.set('X-Device-Type', 'ESP32');
  if (opts.bearerToken) {
    headers.set('Authorization', `Bearer ${opts.bearerToken}`);
  }
  const res = await fetch('/api/v1/esp/state', {
    headers,
    credentials: opts.bearerToken ? 'omit' : 'include',
  });
  const rawJson = await res.text();
  const latencyMs = Math.round(performance.now() - t0);
  if (!res.ok) {
    const parsed = rawJson ? (JSON.parse(rawJson) as { error?: { code?: string; message?: string } }) : {};
    throw new ApiError(
      parsed.error?.code ?? 'ERR_HTTP',
      parsed.error?.message ?? `HTTP ${res.status}`,
      res.status
    );
  }
  const payload = JSON.parse(rawJson) as EspStatePayload;
  const bytes = new TextEncoder().encode(rawJson).length;
  return { payload, bytes, latencyMs, rawJson };
}

export async function espSync(
  commands: EspOutboxCommand[],
  opts: { bearerToken?: string; deviceId?: string }
): Promise<{
  applied: number;
  skipped: number;
  results: CommandResult[];
  state: EspStatePayload;
  bytes: number;
  latencyMs: number;
  rawJson: string;
}> {
  const t0 = performance.now();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const deviceId = opts.deviceId || 'esp32-sim-01';
  headers.set('X-Device-Id', deviceId);
  headers.set('X-Device-Type', 'ESP32');
  if (opts.bearerToken) {
    headers.set('Authorization', `Bearer ${opts.bearerToken}`);
  }
  const res = await fetch('/api/v1/esp/sync', {
    method: 'POST',
    headers,
    credentials: opts.bearerToken ? 'omit' : 'include',
    body: JSON.stringify({ device_id: deviceId, commands }),
  });
  const rawJson = await res.text();
  const latencyMs = Math.round(performance.now() - t0);
  if (!res.ok) {
    const parsed = rawJson ? (JSON.parse(rawJson) as { error?: { code?: string; message?: string } }) : {};
    throw new ApiError(
      parsed.error?.code ?? 'ERR_HTTP',
      parsed.error?.message ?? `HTTP ${res.status}`,
      res.status
    );
  }
  const parsed = JSON.parse(rawJson) as {
    applied: number;
    skipped: number;
    results: CommandResult[];
    state: EspStatePayload;
  };
  const bytes = new TextEncoder().encode(JSON.stringify(parsed.state)).length;
  return { ...parsed, bytes, latencyMs, rawJson };
}
