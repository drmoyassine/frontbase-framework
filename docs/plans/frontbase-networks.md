# Frontbase Networks

Research proposal · 29 December 2026 · Working names · No implementation or release scheduled

**Frontbase Networks** asks how a self-hosted Frontbase app can work alone, discover nearby equipment, cooperate across a site and exchange approved results with other sites. **FrontAgent Swarms** is the part of that research where several independently authorized agents coordinate one task. An instrument can contribute a reading through a gateway without running a model or joining a swarm.

A useful first question is whether two devices can solve a task more accurately together while keeping the underlying records on their owners’ devices. A second question is how little data they need to exchange.

## Boundaries

- Keep the [existing orchestration evidence](../evidence/framework-frontagent-reconciliation.md) distinct from proposed peer discovery and distributed execution. A scheduled agent run alone does not demonstrate either capability.
- Keep [Modules 9–11](frontagent-modules-9-11.md) on their existing path, starting with 9A. Reuse the proposed Context and Permissions Manager, the distinction between offloading and delegation in 9H, and the model and compute boundaries in Module 10. These experiments add no release gate, package, production dependency or required cloud service.
- Treat the names as research labels. Native distribution, device access, swarm participation, hardware purchases, telecom services and live trials each remain unapproved for implementation.

## Four operating modes

| Mode | Example | Connection and failure behavior |
| --- | --- | --- |
| Standalone | A technician checks a local manual or an office user works offline. | Use installed files, a local model and authorized data. Keep this path available when every peer leaves. |
| Proximity | A phone identifies a nearby machine, lab instrument or home sensor. | Compare QR, acoustic discovery and compatible native radios. Require confirmation of the intended peer. Proximity never grants access. |
| Local | A factory, lab, office or home coordinates agents and IoT equipment on its own network. | Try a self-hosted coordinator on the LAN with internet disconnected. A gateway can expose narrowly scoped device readings. Report missing results if a peer disconnects. |
| Federated | Several enterprise sites exchange approved findings while retaining local records. | Compare an existing private WAN or VPN first. A carrier private APN with provisioned SIMs or eSIMs is an optional enterprise experiment. Each site keeps operating during a link outage. |

An app may use several modes at once. Loss of a local connection must never silently widen the audience, move a task to the cloud or enable a new radio.

## First experiment · one site, two agents, one read-only gateway

1. Prepare a synthetic site with two enrolled browser devices, a local Frontbase coordinator and a simulated sensor. Cache the app and models. Disconnect public internet access and verify that no external request is required during a cold restart.
2. Ask which monitored room crossed its configured limit. One agent has readings, another has local limits. Use stable room identifiers, a competing room with a similar name and an unrelated tenant. Permit only the minimum comparison data and source references to travel.
3. Compare one device alone, two agents exchanging permitted summaries and two agents exchanging only identifiers, decisions and missing-data flags. Record when a correct answer is impossible from the evidence available to that configuration. A refusal and a wrong answer are different outcomes.
4. Repeat with a laboratory instrument, factory machine and office or home sensor. Drop a peer, revoke a grant mid-task, replay a stale result and restart the coordinator. Check that a disconnected device can still complete its authorized local work.
5. Record correct answers, abstentions, wrong sources, bytes per task, discovery and completion latency, peak RAM, battery impact and recovery. Report per-case results against a pinned baseline. Investigate whether cooperation improves coverage enough to justify the cost. Stop on unauthorized disclosure, misattributed results or duplicate effects.

## Native app targets

Investigate how the **same published Frontbase app** could be installed as a platform package for **Android, iOS, Windows, macOS and Linux**. Keep the PWA as the baseline. Native packaging should also benefit standalone apps with no agent or network features.

Compare a packaged web UI with a narrow native bridge, a separately installed companion for existing PWAs and platform-specific UI only where measured limitations justify it. Evaluate [Tauri](https://v2.tauri.app/start/) across desktop and mobile and [Capacitor](https://capacitorjs.com/docs) for mobile as candidates. No toolkit has been selected.

For each target, build the same small reference app in a later experiment. Track signed installation, offline first launch with preloaded assets, model storage and inference, permission denial, suspend and resume, local data migration, updates, rollback and uninstall. Verify that app identity, tenant boundaries, published revisions and policy survive each change. Report packaging, native UI, background execution and each radio capability separately. A successful install proves only installation.

## Research sequence after the local experiment

| Priority | Investigation | Evidence needed before proceeding |
| --- | --- | --- |
| P2 | Read-only MQTT gateway | Device identity, topic permissions, stale readings and disconnect handling. |
| P3 | Acoustic discovery and pairing | Compare QR and [ggwave](https://github.com/ggerganov/ggwave) using short-lived invitations. Measure time, false joins and success at 0.5, 2, 5 and 10 metres across phones, noise, orientations and obstructions. Treat [published range measurements](https://arxiv.org/abs/2602.02249) as hypotheses for a PWA. |
| P4 | Native packaging and capability bridge | Compare the targets above. Expose only named, permission-checked operations. An arbitrary page must never call privileged device APIs. |
| P5 | Direct nearby communication | Test [Android Wi-Fi Aware](https://developer.android.com/develop/connectivity/wifi/wifi-aware) and [Apple Wi-Fi Aware](https://developer.apple.com/documentation/wifiaware/adopting-wi-fi-aware) on physical hardware, including cross-platform pairs. Verify discovery and data exchange separately with no hotspot, carrier or router. |
| P6 | Industrial and building integrations | Compare read-only OPC UA, Modbus, Matter and BACnet adapters against simulated devices. Keep physical control and safety interlocks outside the model. |
| P7 | Multi-site federation | Demonstrate independent site operation, selective synchronization, revocation and conflict handling across a network partition. |
| P8 | Private cellular connectivity | Assess carrier coverage, provisioning, permitted routes, recurring cost and isolation. An eSIM supplies subscription credentials. It cannot create a towerless peer link by itself. |

## Participation and trust

- Default to no participation. Show who is requesting help, what may leave the device, the resource budget and a visible Leave control. Bound CPU time, battery use, bandwidth, concurrency and delegation depth. Never enroll visitors just because they opened an app.
- Separate discovery, authenticated pairing, transport and task authorization. An acoustic token can introduce peers. [WebRTC](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Connectivity) still needs a reachable network path. Test a LAN coordinator using secure WebSockets before assuming browser-to-browser reachability.
- Scope each grant to the tenant, app, principal, peer, task, allowed fields and expiry. Check it at the source, before dispatch and before releasing a result. Treat peer outputs as untrusted data. Keep credentials, private chat history, personal memory, model weights and runtime caches local.
- Cancel expired work. Reassign only safe, repeatable reads. Preserve receipts and stop for reconciliation when an action’s outcome is uncertain.

**Next research action when authorized** — freeze the single-site test cases and disclosure rules before choosing a transport or native framework.
