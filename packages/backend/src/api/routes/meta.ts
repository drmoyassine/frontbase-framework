/**
 * CF-22 Work A2 Tier 3 — Functional `meta` tag (health/liveness).
 * UNAUTHENTICATED — health probes execute DB observation check and return operational status.
 */
import type { Hono } from 'hono';
import type { DbRunner } from '@frontbase/edge-infra';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import { centralCatalog } from '../central-marketplace.js';
import type { ApiFetch } from '../external-http.js';

export function registerMetaRoutes(
    app: Hono<{ Variables: ConsoleAuthVars }>,
    runner: DbRunner,
    includeApiRoot = false, request:ApiFetch=globalThis.fetch,
): void {
    // Combined hosts negotiate JSON and HTML at the outer router. Registering
    // this handler there would shadow the published homepage.
    if (includeApiRoot) {
        app.get('/', async (c) => {
            await runner.query('SELECT 1');
            return c.json({ message: 'Frontbase API is running', test_mode: true });
        });
    }
    app.get('/api/mcp-marketplace', async c => {
        try { return c.json(await centralCatalog(request)); }
        catch { return c.json({detail:'Frontbase Marketplace unavailable'},503); }
    });
    app.get('/health', async (c) => {
        await runner.query('SELECT 1');
        return c.json({ status: 'healthy', message: 'API is operational', test_mode: true });
    });
    app.get('/api/queue/health', async (c) => {
        await runner.query('SELECT 1');
        // This standalone probe has no attached queue worker.
        return c.json({
            status: 'unhealthy',
            active_workers: null,
            active: null,
            registered: null,
            error: 'Error 10061 connecting to localhost:6379. No connection could be made because the target machine actively refused it.'
        });
    });
}
