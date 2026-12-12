import { describe, it, expect, beforeEach } from 'vitest';
import { frameworkBackend, readDebugBackend, saveDebugBackend } from '../lib/debugBackend';
import { getApiBase } from '../lib/edition';

describe('Stored backend configuration', () => {
  beforeEach(() => localStorage.clear());

  it('uses the same origin without creating a debug preference', () => {
    expect(readDebugBackend()).toBeNull();
    expect(frameworkBackend()).toEqual({ type: 'frontbase', baseUrl: '' });
    expect(localStorage.getItem('backendConfig')).toBeNull();
  });

  it('reads the 0.5 value without editing it or redirecting authenticated clients', () => {
    const saved = { type: 'fastapi', baseUrl: 'http://localhost:8000', extra: { nested: true } };
    const original = JSON.stringify(saved);
    localStorage.setItem('backendConfig', original);
    const config = readDebugBackend()!;
    expect(config).toEqual({ ...saved, type: 'frontbase' });
    expect(localStorage.getItem('backendConfig')).toBe(original);
    expect(getApiBase()).toBe('');
    saveDebugBackend(config);
    expect(JSON.parse(localStorage.getItem('backendConfig')!)).toEqual(saved);
  });

  it('keeps explicit Express settings and URL intact', () => {
    const config = { type: 'express', baseUrl: 'http://localhost:3001' } as const;
    saveDebugBackend(config);
    expect(readDebugBackend()).toEqual(config);
  });

  it('ignores malformed and unknown preferences without overwriting them', () => {
    for (const raw of ['{', 'null', '{"type":"unknown","baseUrl":""}', '{"type":"express","baseUrl":5}']) {
      localStorage.setItem('backendConfig', raw);
      expect(readDebugBackend()).toBeNull();
      expect(localStorage.getItem('backendConfig')).toBe(raw);
    }
  });
});
