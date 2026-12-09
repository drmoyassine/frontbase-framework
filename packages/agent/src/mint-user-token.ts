/**
 * TASK-235 — server-side GoTrue token minting (the DEC-085 identity pattern,
 * extracted from agent-channel-inbound so every surface reuses ONE copy).
 *
 * `mintUserToken`: exchange the service role for a short-lived session token
 * of the SAME auth user (admin magic-link flow). Returns null on ANY failure —
 * callers degrade, never escalate.
 *
 * `createSessionRenewer`: the ToolCtx.renewSession wiring for long turns. A
 * turn can outlive the caller's ~1h access token (live 2026-09-12 14:05 UTC:
 * a case-summary turn read everything fine, then every save + note +
 * escalation failed PGRST301 on the dead token). On the first expired-token
 * tool error, withSessionRenewal (crm-tools/helpers.ts) renews the caller's
 * session, swaps ctx.token, and re-runs the tool exactly once. One failed
 * renewal exhausts it for the turn — never hammer GoTrue per call.
 *
 * 0.4.1 — the PRIMARY renewal lane is the CALLER's refresh token
 * (`refreshUserToken`, the anon-key `grant_type=refresh_token` grant). The
 * old primary — the admin magic-link mint (`mintUserToken`) — rides
 * `auth.admin` endpoints, which 401 on projects with legacy API keys
 * disabled (studygram since 2026-09-29), so renewal there has been dead
 * since the rotation; the refresh grant needs only the anon key. The mint
 * stays as the FALLBACK for headless callers that have no refresh token.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** A backend's AUTH seam (DEC-101): mint a session token for the SAME auth
 *  user. Supabase backends wrap mintUserToken; others ship the honest
 *  stubMintUserToken — one failed mint exhausts renewal for the turn. */
export type SessionTokenMinter = (authUserId: string) => Promise<string | null>;

/**
 * 0.4.1 — renew a session from the CALLER's refresh token: POST the
 * `grant_type=refresh_token` passwordless grant against GoTrue with the bare
 * ANON key (no admin lane, no service role — works on projects where legacy
 * keys are disabled). GoTrue ROTATES refresh tokens on use, so the renewer
 * must track the response's refresh_token as the next input. Returns null on
 * ANY failure (non-ok status, malformed body, network error) — callers
 * degrade to the fallback lane, never escalate.
 */
export async function refreshUserToken(
  supabaseUrl: string,
  anonKey: string,
  refreshToken: string,
): Promise<{ access_token: string; refresh_token: string } | null> {
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as
      | { access_token?: string; refresh_token?: string }
      | null;
    if (!body?.access_token || !body?.refresh_token) return null;
    return { access_token: body.access_token, refresh_token: body.refresh_token };
  } catch (err) {
    console.error("[mint-user-token] refresh-token renewal failed", err);
    return null;
  }
}

export async function mintUserToken(
  admin: SupabaseClient,
  authUserId: string,
): Promise<string | null> {
  try {
    const { data: userData, error: userErr } = await admin.auth.admin.getUserById(authUserId);
    const email = userData?.user?.email;
    if (userErr || !email) return null;
    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email,
    });
    const actionLink = linkData?.properties?.action_link;
    if (linkErr || !actionLink) return null;
    const verify = await fetch(actionLink, { redirect: "manual" });
    const loc = verify.headers.get("location") ?? "";
    const jwt = loc.match(/access_token=([^&]+)/)?.[1] ?? null;
    if (jwt) return jwt;
    // Some GoTrue versions answer 200 with the tokens in the body instead.
    const body = (await verify.json().catch(() => null)) as { access_token?: string } | null;
    return body?.access_token ?? null;
  } catch (err) {
    console.error("[mint-user-token] token mint failed", err);
    return null;
  }
}

/** 0.4.1 renewer inputs. `admin` keeps the DEC-101 AUTH-seam union (raw
 *  SupabaseClient — wrapped via mintUserToken, the pre-0.2 shape — or the
 *  backend's mintUserToken slice; undefined on no-seam backends) as the
 *  FALLBACK lane. The refresh-token lane needs the project URL + anon key
 *  and the caller's current refresh token; any of them absent = that lane
 *  is off and renewal rides the mint exactly as before (headless channels). */
export interface SessionRenewerOptions {
  admin?: SupabaseClient | SessionTokenMinter | undefined;
  authUserId: string;
  supabaseUrl?: string;
  anonKey?: string;
  refreshToken?: string;
}

/** The ToolCtx.renewSession wiring for long turns. Renewal ORDER (0.4.1):
 *  refresh-token grant FIRST (anon key — works where the GoTrue admin lane
 *  401s on legacy-key-disabled projects), the admin mint as fallback, and
 *  null on total failure. Exhausted-flag semantics unchanged: a total
 *  failure exhausts renewal for the turn — never hammer GoTrue per call.
 *  Call form: the 0.4.1 opts object, or the pre-0.2 positional union
 *  `(mint, authUserId)` — detected by the presence of `authUserId`, which
 *  neither a SupabaseClient nor a minter function carries. */
export function createSessionRenewer(
  mintOrOpts: SupabaseClient | SessionTokenMinter | SessionRenewerOptions | undefined,
  legacyAuthUserId?: string,
): (() => Promise<string | null>) | undefined {
  const opts: SessionRenewerOptions =
    mintOrOpts !== null && typeof mintOrOpts === "object" && "authUserId" in mintOrOpts
      ? mintOrOpts as SessionRenewerOptions
      : { admin: mintOrOpts, authUserId: legacyAuthUserId ?? "" };
  // Headless no-auth turns run at anon authority — nothing to renew.
  if (!opts.authUserId) return undefined;
  const mintFn: SessionTokenMinter | undefined =
    typeof opts.admin === "function"
      ? opts.admin
      : opts.admin
      ? (uid: string) => mintUserToken(opts.admin as SupabaseClient, uid)
      : undefined;
  let exhausted = false;
  // GoTrue ROTATES refresh tokens — every successful refresh replaces this
  // with the response's refresh_token, so the NEXT renewal of a >2h turn
  // still works. One failed refresh retires the token for the turn (a dead
  // refresh token stays dead — retrying it per call would hammer GoTrue).
  let latestRefresh = opts.refreshToken ?? null;
  return async () => {
    if (exhausted) return null;
    if (latestRefresh && opts.supabaseUrl && opts.anonKey) {
      const refreshed = await refreshUserToken(opts.supabaseUrl, opts.anonKey, latestRefresh);
      if (refreshed) {
        latestRefresh = refreshed.refresh_token;
        return refreshed.access_token;
      }
      latestRefresh = null;
    }
    const t = mintFn ? await mintFn(opts.authUserId) : null;
    if (!t) exhausted = true;
    return t;
  };
}
