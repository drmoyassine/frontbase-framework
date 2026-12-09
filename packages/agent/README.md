# Frontbase Agent

The headless turn engine, agent definition, and control-plane HTTP router for Frontbase and other hosts.

This package adopts the engine and contract from agent-runtime 0.5.0 at ffdcdcdaf3d1b1b029289f09f38577b82cbafc7e. The included source and database reference migrations retain the upstream MIT license.

- Import the turn engine from the package root or the run-agent-turn subpath.
- Import validation and compilers from the control-plane subpath and the HTTP router and store interface from control-plane-api.
- Configure the host settings through kernel/env before importing agent-profile or the turn engine when you need to override settings read at module load.
- Authenticate the caller in the host before invoking the HTTP router. The store enforces the caller scope. Keep Supabase service credentials and model provider credentials on the server.
- The inherited SQL in reference/migrations targets an existing agent-runtime schema. Use it as a reference when implementing a store. It depends on the upstream base migrations and is not a standalone Frontbase install.

Run pnpm build and pnpm test for the built package acceptance suite. Run pnpm test:source from this package for the inherited Deno tests.
