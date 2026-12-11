import { describe, expect, it } from 'vitest';
import { decryptStoredApiKey, encryptApiKey, normalizeBaseUrl, type LlmConfig } from '../src/services/llm-provider.js';

describe('LLM provider configuration safety', () => {
  it('accepts HTTPS OpenAI-compatible base URLs and normalizes trailing slashes', () => {
    expect(normalizeBaseUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1');
  });

  it.each([
    'http://api.example.com/v1',
    'https://localhost/v1',
    'https://service.localhost/v1',
    'https://127.0.0.1/v1',
    'https://[::1]/v1',
    'https://user:pass@api.example.com/v1',
    'https://api.example.com/v1?token=x',
  ])('rejects unsafe provider URL %s', (url) => {
    expect(() => normalizeBaseUrl(url)).toThrow();
  });

  it('encrypts API keys and rejects ciphertext tampering or the wrong password', () => {
    const encrypted = encryptApiKey('secret-provider-key', 'owner-password');
    const row: LlmConfig = {
      base_url: 'https://api.example.com/v1', model: 'model-a',
      api_key_encrypted: encrypted.encrypted, api_key_iv: encrypted.iv, api_key_tag: encrypted.tag,
    };
    expect(decryptStoredApiKey(row, 'owner-password')).toBe('secret-provider-key');
    expect(() => decryptStoredApiKey(row, 'wrong-password')).toThrow();
    expect(() => decryptStoredApiKey({ ...row, api_key_encrypted: Buffer.from('tampered').toString('base64') }, 'owner-password')).toThrow();
  });
});
