import { createDecipheriv, createCipheriv, randomBytes, scryptSync } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import https from 'node:https';
import type { DatabaseSync } from 'node:sqlite';

const REQUEST_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 512 * 1024;

export interface LlmConfig {
  enabled?: number;
  base_url: string;
  model: string;
  api_key_encrypted: string;
  api_key_iv: string;
  api_key_tag: string;
}

export function normalizeBaseUrl(raw: string): string {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('Base URL không hợp lệ.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !url.hostname || url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) {
    throw new Error('Provider chỉ được dùng HTTPS với host công khai; không cho phép localhost hoặc thông tin đăng nhập/query/fragment.');
  }
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(url.hostname) || url.hostname.startsWith('[')) {
    throw new Error('Provider phải dùng hostname công khai, không dùng IP trực tiếp.');
  }
  return url.toString().replace(/\/+$/, '');
}

function isPublicAddress(address: string, family: number): boolean {
  if (family === 4) {
    const octets = address.split('.').map(Number);
    if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    const [a, b, c] = octets as [number, number, number, number];
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b! >= 64 && b! <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)) ) || (a === 203 && b === 0 && c === 113));
  }
  const first = Number.parseInt(address.split(':')[0] || '0', 16);
  // Accept only global-unicast 2000::/3. Deny documentation and transition ranges.
  return first >= 0x2000 && first <= 0x3fff && !address.toLowerCase().startsWith('2001:db8:') &&
    !address.toLowerCase().startsWith('2001:0:') && !address.toLowerCase().startsWith('2002:');
}

function encryptionKey(ownerPassword: string): Buffer {
  // Derive at runtime; ciphertext is useless without the server's OWNER_PASSWORD.
  return scryptSync(ownerPassword, 'realchill-llm-config-v1', 32);
}

export function encryptApiKey(apiKey: string, ownerPassword: string): { encrypted: string; iv: string; tag: string } {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(ownerPassword), iv);
  const encrypted = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()]);
  return { encrypted: encrypted.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
}

export function decryptStoredApiKey(row: LlmConfig, ownerPassword: string): string {
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(ownerPassword), Buffer.from(row.api_key_iv, 'base64'));
  decipher.setAuthTag(Buffer.from(row.api_key_tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(row.api_key_encrypted, 'base64')), decipher.final()]).toString('utf8');
}

export function loadLlmConfig(db: DatabaseSync, ownerPassword: string): LlmConfig | null {
  const row = db.prepare("SELECT llm_enabled AS enabled, llm_base_url AS base_url, llm_model AS model, llm_api_key_encrypted AS api_key_encrypted, llm_api_key_iv AS api_key_iv, llm_api_key_tag AS api_key_tag FROM worlds WHERE id = 'default'").get() as LlmConfig | undefined;
  return row?.api_key_encrypted && row.api_key_iv && row.api_key_tag ? row : null;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

async function requestJson(endpoint: string, apiKey: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const url = new URL(endpoint);
  const records = await withTimeout(lookup(url.hostname, { all: true, verbatim: true }), 3_000, 'Provider DNS lookup timed out.');
  if (!records.length || records.some((record) => !isPublicAddress(record.address, record.family))) {
    throw new Error('Provider hostname resolves to a non-public address; request blocked.');
  }
  const address = records[0]!;
  const body = await new Promise<Buffer>((resolve, reject) => {
    const req = https.request(url, {
      method: init?.method ?? 'GET',
      headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json', ...(init?.headers as Record<string, string> | undefined) },
      // Pin DNS resolution to the vetted address to prevent rebinding between validation and connect.
      lookup: (_hostname, _options, callback) => callback(null, address.address, address.family),
      servername: url.hostname,
    }, (res) => {
      if ((res.statusCode ?? 500) < 200 || (res.statusCode ?? 500) >= 300) {
        res.resume(); reject(new Error(`Provider returned HTTP ${res.statusCode ?? 500}.`)); return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_RESPONSE_BYTES) { req.destroy(new Error('Provider response exceeded 512 KB.')); return; }
        chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.setTimeout(REQUEST_TIMEOUT_MS, () => req.destroy(new Error('Provider request timed out.')));
    req.on('error', reject);
    if (typeof init?.body === 'string') req.write(init.body);
    req.end();
  });
  const parsed: unknown = JSON.parse(body.toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Provider response was not a JSON object.');
  return parsed as Record<string, unknown>;
}

export async function fetchProviderModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const base = normalizeBaseUrl(baseUrl);
  const result = await requestJson(`${base}/models`, apiKey);
  const data = result.data;
  if (!Array.isArray(data)) throw new Error('Provider /models response must contain a data array.');
  return data.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const id = (item as { id?: unknown }).id;
    return typeof id === 'string' && id.length <= 160 ? [id] : [];
  }).slice(0, 500);
}

export async function testProviderConnection(baseUrl: string, apiKey: string, model: string): Promise<void> {
  const base = normalizeBaseUrl(baseUrl);
  const result = await requestJson(`${base}/chat/completions`, apiKey, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply only with: OK' }], max_tokens: 8, temperature: 0 }),
  });
  if (!Array.isArray(result.choices) || result.choices.length === 0) throw new Error('Provider test response did not contain a completion.');
}

export async function callLlmJson(db: DatabaseSync, ownerPassword: string, modelOverride: string | undefined, system: string, user: string): Promise<unknown> {
  const config = loadLlmConfig(db, ownerPassword);
  if (!config) throw new Error('LLM provider is not configured.');
  if (!config.enabled) throw new Error('LLM provider is disabled.');
  const apiKey = decryptStoredApiKey(config, ownerPassword);
  const base = normalizeBaseUrl(config.base_url);
  const result = await requestJson(`${base}/chat/completions`, apiKey, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: modelOverride || config.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], response_format: { type: 'json_object' }, temperature: 0.2 }),
  });
  const choices = result.choices as Array<{ message?: { content?: unknown } }> | undefined;
  const content = choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('Provider returned no JSON content.');
  return JSON.parse(content) as unknown;
}
