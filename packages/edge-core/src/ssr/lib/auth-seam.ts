/**
 * Tenant-aware authentication lives in @frontbase/edge-infra.
 * The engine only knows "give me the user for this request", injected via
 * `configureEngine({ resolveUser })`. Default: anonymous.
 */
import type { UserContext } from './IAuthProvider.js';
import { engineConfig } from '../../config.js';

export async function getUserFromSession(request: Request, tenantSlug?: string): Promise<UserContext | null> {
    return engineConfig().resolveUser(request, tenantSlug);
}
