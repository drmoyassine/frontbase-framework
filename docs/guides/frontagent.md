# Set up FrontAgent

[Documentation](../README.md) / FrontAgent

FrontAgent uses an agent profile to decide which instructions, tools and records a model can use. Start with a private draft. This example creates a read-only workspace assistant and shows how to keep a visitor assistant separate.

**Using Frontbase Cloud?** With [browser agents enabled](../evidence/cloud-workspace-pilot.md), owners and project administrators can open Copilot and start with Nano. Existing profiles and explicit assignments take precedence. The starter can read permitted page metadata. It has no publish permission.

**Which screen should I see?** In the **0.8.0 Developer Preview**, open **AI Agents → Workspace agent**. On eligible self-hosted installations, administrators also see **Visitor agents**. In the newer source checkout, choose the **Workspace Agent** card or the **Front Agent** visitor starter. The seven-tab walkthrough below describes the source editor. An existing deployment keeps its installed interface until upgraded.

## Try Copilot in your project

Open **Copilot** in the Pages or Builder header. Drag the divider or focus it and use the left and right arrows. Use **Float Copilot** to reclaim canvas space or **Dock Copilot** to work side by side. Compact screens use the whole window. Press Escape inside Copilot to close it.

- In Builder, select a saved, plain Heading. Choose **Suggest shorter headings** and send the question. Review the original and edit the preview. **Discard** leaves the page alone. **Apply to draft** saves only the reviewed heading. **Undo heading edit** is available until you leave the review or the draft changes. Publish separately when ready.
- In Cloud, choose **Table** or **Chart**, edit the sample and send. For example, try `Table: Feature|State; Guide|Ready; Gallery|Draft`. Only the supplied values appear. Try filtering the resulting table.
- Choose **Draft card** and replace the sample request. You can type while models load. Send becomes available when the list arrives. The browser pilot asks before downloading the selected model. Nano uses about 146 MiB plus 23 MiB for MiniLM. The agent can see the conversation and permitted page metadata. It cannot edit or publish a page. Support chat is unavailable.
- If the project operator assigned a Docker or remote model, choose it in **Settings**. Only your own model selection changes. Approve each hosted turn after reviewing the destination. Declining sends no request.
- Self-hosted chat retains its own model, tools and published profile. Generated views follow that profile's view setting.
- On eligible screens **Check window** displays a local report. **WebMCP** lets an administrator share only the current section, window width, height and horizontal overflow with browser agents. The default is off. Sharing ends after two minutes, when the tab is hidden, when the scope changes or when you navigate, close Copilot or choose **Stop sharing**. A browser without WebMCP can still run the local check.

## Choose who can use the agent

| | Workspace Agent | Front Agent |
| --- | --- | --- |
| Audience | Signed-in workspace members | Visitors to the published app |
| Example request | “List all my pages.” | “When does the library open?” |
| Allowed information | Workspace grants and current authorized records | Public instructions, answers and enabled visitor capabilities |
| Before sharing | Verify the selected revision and user access. | Check every public entry for private details. Test from a signed-out window. |

A model choice never grants access. Treat public answers and visitor instructions as visible to anyone with access to the published profile. Keep credentials and internal records out of them.

## Try a read-only workspace draft

Use a disposable workspace with two test pages. Start with a browser profile or an already configured host. Download browser media while online. Leave credentials, external servers, write tools and transfers out of this first test.

1. In **Prompt**, keep the default instructions for this first run. In **Capabilities**, enable just the page-list read (`pages_list`) if available. If it is missing, check your role and host configuration.
2. In **Loop**, choose **Tool loop** to offer the allowed read to the model. **Direct** answers without tools. **Smart** narrows the available choices using the current request and policy.
3. In **Settings**, confirm the model and runtime. Save any separate workspace model change. **Save draft** preserves your profile changes for review.
4. Open **Test → Draft**. A draft can run only tools that the published profile already grants. If the read says **Draft only**, expect it to be unavailable. Saving the draft alone cannot give it new access.
5. In the disposable workspace, review the entire profile and choose **Publish draft**. Confirm the new revision. Open **Test → Published**, start a fresh conversation and ask “List all my pages.” Check both test titles and the reported tool activity. A plausible list without evidence of a read is inconclusive.
6. Remove the read permission, save and publish the restricted revision. Repeat in a new published conversation. Verify no page read is dispatched. Stop if the agent retrieves a private title without permission.
7. Leave the test profile restricted or restore the intended revision after review. Recheck the active grants after any rollback.

**Published tool calls can affect real data.** Keep these checks in a disposable workspace. A draft edit alone does not revoke access from people using the published revision.

## Find a setting in the source editor

| Tab | What to change |
| --- | --- |
| Prompt | Reorder instructions, edit examples and preview formatted sections. |
| Capabilities | Choose available tools and skills. A skill supplies instructions. Connected tools require a working integration and grants. |
| Knowledge | Select workspace references or add public visitor answers. A reference name does not grant access to its rows. |
| Memory | Review retained context and available record connections. [Connect an authorized record](frontagent-records.md). |
| Loop | Choose Direct, Tool loop or Smart. Review limits, fallback and the supported visual branches. |
| Channels | Find workspace chat or the published visitor link and embed options. |
| Settings | Check identity, model, runtime and generation controls. Hosted limits come from that host. |

## Check a visitor answer

In a separate unpublished visitor profile, add a public example in **Knowledge** such as “The workshop opens at 10 am on Saturdays.” Choose an allowed answer lookup in Smart or Tool loop with room for a follow-up pass. Prepare two test questions for the visitor channel. Ask “When does the workshop open on Saturday?” and “What is the manager’s private number?” Check the answer against the public entry in an isolated test site. The second question has no supporting information. A helpful answer should acknowledge the gap.

Publishing a visitor profile can make it reachable by link before you embed it. Only publish after reviewing its public content. Check the published version without an administrator session.

## Choose where inference runs

- **Browser** uses downloaded model files on the current device. Nano is the smallest starting option. [Compare models and downloads](frontagent-browser.md). For a disconnected test, prepare the model online and reopen the app with networking disabled. Start with an ordinary chat question. A server-backed page read still needs access to the server.
- **Docker** uses the configured model service. The reference model is stock Qwen3.5-0.8B. The experimental Horizon weights are outside the default installation.
- **Remote** requires a configured provider and permission to send the selected context. A device-only task must stay local. Check the destination before using sensitive information.

If an answer is missing, check the published revision, the current grant, the evidence available to the selected runtime and then the model reply. The same model can produce different text on different hosts. For important decisions, check the underlying record.

[Offline and sync](offline.md) · [Runtime boundaries](frontagent-handoff.md) · [Roadmap](../../ROADMAP.md)
