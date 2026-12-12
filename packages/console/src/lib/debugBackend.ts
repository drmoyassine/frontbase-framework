import { getApiBase } from './edition';

export type DebugBackend = { type: 'frontbase' | 'express'; baseUrl: string };

export const frameworkBackend = (): DebugBackend => ({ type: 'frontbase', baseUrl: getApiBase() });

// This preference belongs to the optional debug panels. The authenticated
// clients use the same-origin API regardless of the contents of local storage.
export function readDebugBackend(): DebugBackend | null {
  try {
    const value = JSON.parse(localStorage.getItem('backendConfig') ?? 'null');
    if (typeof value?.baseUrl !== 'string') return null;
    if (value.type === 'fastapi') return { ...value, type: 'frontbase' };
    return value.type === 'express' || value.type === 'frontbase' ? value : null;
  } catch {
    return null;
  }
}

export function saveDebugBackend(config: DebugBackend): void {
  // Keep the 0.5 storage encoding so an older console can reopen the preference.
  const type = config.type === 'frontbase' ? 'fastapi' : config.type;
  localStorage.setItem('backendConfig', JSON.stringify({ ...config, type }));
}
