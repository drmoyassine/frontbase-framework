# Local Frontbase MCP integrations

This prototype lives at `@frontbase/agent/mcp-sdk` in the workspace. It serves trusted code using a stateless Fetch handler and the tools subset of MCP 2025-06-18. The example prepares keyword seeds offline. It has no Google credentials, campaign access or live search data.

## Try the example

From the repository root with the locked dependencies installed, run

```sh
pnpm --filter @frontbase/agent build
pnpm --filter @frontbase/agent test
node packages/agent/examples/keyword-seeds.mjs --manifest
node packages/agent/examples/keyword-seeds.mjs
```

The last command prints a loopback endpoint and an ephemeral bearer token. Keep it private. Stop the process with Ctrl+C. A client on the same machine can send `Authorization: Bearer <token>` to that URL and call `prepare_keywords` with `{"keywords":["الكويت"," Kuwait ","kuwait"]}`. Expect two unique phrases and one duplicate removed. A remote Edge Engine cannot reach this loopback address.

## Integration contract

1. Define each tool with a stable name, description, permission, effect, Zod fields and handler. Use JSON-compatible schemas and return a JSON object. The SDK derives the public input schema from the same strict object it uses for validation.
2. Call `defineIntegration` with an ID, title, numeric three-part version and unique tools. Its serializable `manifest` is catalog metadata. Keep credentials and customer data out of schemas, defaults and descriptions.
3. Mount `integration.handler(options)` at an installation-specific route. Bind the tenant from trusted deployment configuration. Authenticate each request and return the verified tenant, subject and permissions. Check credential audience, expiration, revocation and installation access in the host. The handler rejects other tenants. Resolve provider credentials separately on the server.
4. Writes require a grant and an independent host approval callback. Bind approval to installation, tenant, subject, integration version, tool and validated arguments, expire it and consume it atomically. Recheck provider account ownership in the tool. Never treat a model-supplied flag as approval.
5. Attach the URL to the server-side agent profile as a Streamable HTTP MCP server. Use a dedicated scoped credential. The test uses synthetic caller tokens in an isolated loopback setup. Never forward workspace tokens to third parties. A profile allowlist narrows discovery. The server must authorize every invocation, including direct calls.

## Central Marketplace

The public SDK remains available. The framework now reads versioned listings from the Frontbase registry through `GET /api/mcp-marketplace`. Browsing needs no installation credentials. The host validates public metadata and the SHA-256 of each module. An unavailable registry leaves manually connected MCPs usable. Only supported free template versions can open the local template installer.

Choose **Marketplace → MCP Servers**, review the package, select a connected Cloudflare provider or configured local Tools service, and confirm. Grant individual tools in Agent Tools after deployment. The Cloud backend holds the registry secret. Self-hosts authenticate release requests with their existing Frontbase ID link. Paid releases require a matching operator-issued grant. Checkout remains disabled. Unlinking blocks new downloads. Free preview installations retain their pinned release. Managed paid calls require a current authorization check.

Docker Compose starts a dedicated Tools service on an internal network. The setup job provisions a random shared credential in separate volumes. Only the application and Tools service share the private network. No Docker socket or public Tools port is required. The host sends the verified module to the service. A fresh restricted child process receives the selected module and request for each call. This runtime is for trusted, reviewed modules. The parent and children share a container resource budget. Cloud and serverless hosts cannot select this target.

Use **Manage MCP servers → Check for updates** to review the proposed digest. **Roll back** selects the previous version. The host keeps installation IDs and grants across upgrades. Resolve pending proposals first. Rollback switches executable code only. Verify state compatibility before a release. Local removal deletes the active and retained releases. Cloudflare removal deletes the independent Worker. If a provider change fails, verify the active deployment and tool discovery before reactivating an installation.

Previous built-in connections remain stored and paused. Redeploy from the catalog, review permissions and grant the new tools explicitly. Credentials, previous proposals and profile grants are never copied. The simulation preview accepts no provider credentials. Keep the previous host version until you are ready to lose live access. Test the registry and Cloud exchange before upgrading self-hosts.

## Independent Cloudflare Workers

On self-hosted Frontbase, connect a Cloudflare provider with an account ID, Workers Scripts edit token and an existing workers.dev subdomain. In the host environment set `FRONTBASE_MCP_EDGE_CATALOG` to a JSON array. Replace these illustrative values with the HTTPS URL and lowercase SHA-256 of the exact reviewed bundle.

```json
[{"id":"demo-server","title":"Demo server","version":"1.0.0","url":"https://example.org/demo.mjs","sha256":"0000000000000000000000000000000000000000000000000000000000000000"}]
```

Restart the host to load catalog changes. Omitted or invalid catalogs list no third-party packages. Only workspace administrators can see provider choices and package digests. The package must be a self-contained ES module up to 2,000,000 bytes with a default Fetch handler supporting stateless JSON MCP POST at /mcp, including tools/list and tools/call. Bundle dependencies before publication. Stdio processes, SSE-only servers and packages needing additional bindings require adaptation. Review code and data handling before listing. Workers can make outbound calls and consume account resources.

In **Marketplace → MCP Servers**, choose **Deploy** on a Cloudflare Worker card, select the account and confirm **Deploy Worker**. Each deployment receives its own script, workers.dev URL and encrypted installation credential. Frontbase checks the artifact digest, uploads a gateway and module, enables the endpoint and probes tool discovery. It records an Edge Engine and installation after discovery. The gateway removes incoming headers before invoking the package. The Worker is a trust boundary for the whole package. Grant tools separately. Deleting this managed installation also removes its Worker and engine registration. Keep the provider connected until removal. If cleanup fails, check the reported script name in Cloudflare before retrying. The provider and local database cannot commit atomically.

Local tests execute the uploaded wrapper with a fixture module and simulated Cloudflare responses. Live provider permissions, DNS propagation, billing and third-party compatibility are unverified.
