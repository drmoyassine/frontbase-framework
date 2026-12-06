# Private form document scanner

Run `server.mjs` on Node 22 with `SCANNER_PORT` and a randomly generated `SCANNER_TOKEN` of at least 32 characters. Put it behind your HTTPS proxy. Set `CLAMD_HOST` and `CLAMD_PORT` if the private ClamAV daemon is outside the same Compose network or uses a different port.

The scanner accepts raw bytes on `POST /scan` with a bearer token. A clean result returns 204. A rejected file returns 422. Other responses indicate an unavailable scanner or invalid request. Request data is streamed to ClamAV from bounded memory and the service does not store the file. Keep the ClamAV listener on a private network and keep its signature database current. Configure `AlertEncrypted yes`, `AlertExceedsMax yes` and a `StreamMaxLength` and `MaxFileSize` of at least 8 MiB.

Read the public OpenAPI document at `GET /openapi.json` or import that URL into an OpenAPI client. The specification lists the request, authentication, size limit and verdict codes. It contains no operational credentials.

Set `FRONTBASE_FORM_SCANNER_URL` to the HTTPS endpoint, including `/scan`, and `FRONTBASE_FORM_SCANNER_TOKEN` to the matching deployment secret. The runtime requires a clean result before releasing a document. If a restart interrupts cleanup, expire the private storage prefix ending in `frontbase-quarantine/` after one day. Released documents use the separate `frontbase-inquiries/` prefix.

Configure Turnstile in **Settings → Security → Bot Protection → Require Turnstile on public forms**. A deployment can provide defaults through `FRONTBASE_FORM_TURNSTILE_SITE_KEY` and `FRONTBASE_FORM_TURNSTILE_SECRET`. Register the public hostnames on the widget. Frontbase checks the hostname and the `frontbase_form` action during server-side verification.
