# Public Cloud workspace gateway

This Worker serves the managed Frontbase Cloud public zone. It has no credentials or database of its own. The [launch plan](../../docs/plans/cloud-public-launch.md) and [qualification record](../../docs/evidence/cloud-app-publishing.md) separate the free-page checks from the remaining launch gates.

## Routing contract

| Incoming HTTPS request | Result |
| --- | --- |
| `frontbase.app` or `www.frontbase.app`, path `/` or `/signup` | Fixed 302 to `https://app.frontbase.dev/admin/signup`. No query parameters carried over. |
| `<slug>.frontbase.app/<path>` | Validate against the [registration policy](../../packages/backend/src/tenancy/host.ts), then use the Cloud renderer through the `PUBLISHED` service binding. |
| Admin, setup, API, reserved or malformed paths, non-GET/HEAD methods | 404 before forwarding. |
| Unknown or suspended tenant, missing publication, fallback HTML | 404. Keep the draft and generic demo inaccessible. |
| Binding exception or upstream server error | Generic 503. Use a scoped trace for diagnosis. |

The renderer uses the tenant label under its configured base domain. The gateway constructs the internal URL and explicit Host together. Never fetch this address using public DNS. The browser stays on the public domain. The binding receives only the host and Accept headers from the request builder. The gateway discards query data, request credentials, response cookies and cross-origin redirects.

The current contract is anonymous, read-only rendering. The gateway requires the renderer's `X-Frontbase-Published-Page: public` marker on successful HTML. HEAD uses the same check as GET. A public layout without the marker stays unavailable. Qualify additional page types explicitly before expanding this rule. The gateway removes the console editing script and points the starter's admin link at the trusted console. Keep forms, authenticated visitor calls and query-dependent pages outside the supported claim until separately tested.

## Verification

From a built checkout with locked dependencies, run these commands in order.

```sh
node --test examples/community-sites/worker.test.mjs
pnpm console:build -- --cloud
pnpm --filter @frontbase/example-cf-full smoke:cloud
```

The gateway suite bundles the real entry with esbuild. The Cloud smoke suite uses the real application, a local SQLite database and disposable identities. It also checks the service contract used by the gateway. The hosted test requires separate approval for disposable accounts on a live target.

## Safe rollout and reversal

1. Read the current gateway and renderer versions, zone routes and binding target. Store the IDs and traffic allocations in the private operator record. Stop on unexpected drift. Keep unrelated zones and deployments pinned.
2. Use an isolated service-binding test with a known public page and an unknown name. Check the published marker, matching tenant content and opaque 404s. Stage a version with zero traffic. Compare bindings, compatibility settings and exact artifact digest before promotion.
3. Promote the verified gateway version only. Verify the wildcard, then the two exact signup routes. A wildcard excludes the apex. Keep operator console sessions off visitor hosts. Never redirect user-supplied URLs from signup.
4. Recheck two independent owners, independent public browsers, unpublished edits, updates, blocked cross-owner reads and writes, withdrawal and asset delivery. Stop and restrict serving if any wrong page, private content or session is exposed.
5. If a forward change fails, first verify that its version is still active. Restore traffic to the last verified compatible gateway while preserving the renderer binding. Restore only the exact route entries changed by the rollout if necessary. Prefer an unavailable response over a known broken or unsafe version. Repeat the positive and negative checks and record the result. No database update is needed to reverse the gateway.
