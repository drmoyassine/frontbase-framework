import { afterEach, describe, expect, it, vi } from 'vitest';
import { pageTargets } from './pageTargets';

const system = { id: 'local-edge', name: 'Control plane', url: 'https://app.frontbase.dev', edge_db_id: 'sys', is_system: true };
describe('page publishing targets', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('retains self-host behavior', () => {
    expect(pageTargets([system], false, '_root')).toEqual([system]);
  });
  it('does not invent targets without a system engine or workspace', () => {
    expect(pageTargets([], true, 'alice')).toEqual([]);
    for (const slug of [undefined, '_root', '_default', 'a.b', 'bad/url']) {
      expect(pageTargets([system], true, slug)).toEqual([]);
    }
  });
  it('exposes only the tenant publication origin and rejects collisions', () => {
    vi.stubGlobal('window', { location: new URL(system.url) });
    expect(pageTargets([system, { ...system, is_system: false, id: 'local' }], true, 'alice'))
      .toEqual([{ id: 'local', url: 'https://alice.frontbase.app', name: 'Frontbase Cloud' }]);
  });
  it('supports the loopback Cloud fixture without routing to production', () => {
    vi.stubGlobal('window', { location: new URL('http://app.localhost:8080') });
    expect(pageTargets([system], true, 'bob')[0].url).toBe('http://bob.localhost:8080');
  });
});
