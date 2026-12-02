# Study-in-USA inquiry workflow

## Agreed Form design and delivery order

The table records the agreed design. See [institution picker delivery](#institution-program-picker-2026-11-29) for deployed behavior and outstanding work. Study-in-USA supplies the first acceptance case for a reusable Frontbase Form.

| Surface | Agreed behavior |
|---|---|
| General | One Form and one field editor. Put **Form mode** above the title. Create Record and Edit Record select a datasource and table. Edit defaults to the current page record when compatible, or offers the existing filter controls to match exactly one authorized row. Custom defines its own fields and submission behavior. Keep the button label here and add Start, Center and End alignment with RTL support. |
| Fields | Populate eligible writable columns from the selected table. Put the inclusion switch between the grip and field name. Show the enabled count and a mixed-state enable-all control. Disabling a field preserves its configuration and excludes it from submission. Schema refreshes preserve order and overrides. Canvas and sidebar share ordering and the same details dialog. |
| Field details | Stable key and optional column mapping, label, component, help text, placeholder, default, width, display conditions and validation. Extend the existing Liquid picker to authored text, contextual defaults and condition values. Keep field keys, column identities and workflow pins explicit. Preserve author configuration when changing modes and identify incompatible mappings before saving. |
| Options | **Duplicate records** belongs to Create Record. Allow duplicates by default subject to database constraints, or prevent them using a datasource-enforced unique key, including composite keys. Protect every mode automatically from double-clicks and retries. A repeat inquiry from the same contact can be legitimate. |
| Actions | Create/Edit first commits one authorized record. An optional version-pinned **On submit** workflow runs after success. A rejected write queues nothing. Retrying a failed follow-up must not repeat the write. Add **Open workflow** to the existing action dialog and retain the form draft and selected version when the author returns. Custom can delegate the whole create/update decision to its workflow. |

**Related choices.** Single Select and Multi Select share one choice editor with Manual choices, Saved View and Existing page list as sources. Reuse the configured view filters, search and record scope. Store stable IDs separately from localized option labels. A page list supplies its full eligible query, including records beyond the current page. A dependent field can filter by another form field and must clear stale selections when its parent changes. Recheck eligibility on submission.

**Allow Other** is optional and off by default. Its option label and prompt are translatable. In single select it replaces the listed choice. In multi select it can accompany listed choices. Require text only while Other is selected and omit it when deselected. Pass IDs and Other text as separate values. For Create/Edit, require compatible destinations for the selected IDs and separate text mapping when Other is enabled.

1. **Unify the editor and preserve existing forms.** Round-trip an existing database form and the seven-field bilingual inquiry in Builder. Preserve field keys, translations, receipt behavior and the existing workflow v1. Deliver field inclusion, button alignment and the workflow canvas link here.
2. **Deliver related choices on institution detail.** Configure Program from the institution-scoped Programs list or Saved View in Builder. Exercise single, multi and Other in EN/AR, including empty results, pagination, and rejection of an ineligible ID. Verify the workflow receives stable IDs and separate text in an isolated submission. Verify all four live inquiry placements with reads only.
3. **Finish Create/Edit write behavior.** Verify authorized single-record matching, duplicates under concurrency, automatic retry protection, and durable post-save workflow dispatch. Exercise write failure and follow-up retry without a second database write.
4. **Complete the field catalog.** Text, text area, choice lists, radio, switch, checkbox, date, hidden, image and file upload. Provide type-specific validation for email, numeric and price ranges, lengths, consent, selection counts, date bounds, and optional custom patterns and error messages. Use a country picker and validated international phone format. Keep file/image storage mapping and limits explicit. Apply the same rules server-side and localize the visitor-facing copy.

The first use case is Program selection above the institution address. The proposed follow-ons are a prefilled current program on program detail and optional dependent Institution → Program fields on standalone and article forms. Production CRM submissions and email deliverability work are outside this verification.

The public Builder Form supplies the fields. The published workflow selects Studygram DB from Data Studio. Its first action calls the [Studygram transaction](../../examples/study-in-usa/inquiry-crm.sql). Its second action emails the submitter after the transaction commits.

| Input | CRM destination | Rule |
|---|---|---|
| Email | `public.contacts.email` | Match a single contact by case-insensitive email within Studygram’s scope. Ambiguous or out-of-scope matches require review. |
| First name, last name, phone, preferred contact method | New Lead in `public.contacts` | Identify new leads as Inquiry from study-in-usa.com, owned by Studygram Inc. Existing contacts retain their profile. Staff can reconcile new details from the communication. |
| Message, consent, submitted details, page and record context | `public.communications` | One received Lead Communication per submission, linked by `applicant_id`. Preserve the consent wording and page revision. A public submission does not authenticate the sender as a CRM user. |
| Follow-up | `public.activities` | One Open Lead Inquiry linked through `related_contact_id`. The initial mapping leaves individual assignment to Studygram. |
| Submission UUID | Private receipt | One transaction records the contact link, communication, activity and receipt. Retrying that UUID cannot create another note or task. |
| Confirmation | Worker transactional sender | Send a short receipt in the submission language with its reference. The existing verified-destination binding supports the designated test inbox. Broad public confirmations require a sender permitted to deliver to other addresses. |

The general inquiry page uses the existing slug `/submit-university-inquiry/`. All six Booking for X layouts link there through the shared footer. Institution, program and blog article layouts also contain a Builder Form so visitors can inquire about the record they are reading. Each uses version 1 of the same workflow. The CRM uses its existing managed lists, ownership and database triggers.

## Production verification, 2026-11-28

The Builder Form on **Submit an inquiry** uses version 1 of **Inquiry follow-up · Studygram DB**. The single-page publication carried forward the site's six existing layouts. Both language routes returned HTTP 200 with an enabled form and `Cache-Control: no-store`. The English and Arabic homepages, Explore, Blog, Washington State University and Advertising also returned HTTP 200 after publication.

One browser submission returned the visitor receipt. Its initial CRM transaction rolled back because Studygram generates `activities.status`. The corrected mapping lets the database calculate status. For this specific three-step workflow, an administrator can recover the original encrypted submission from **Builder → Form → Recent inquiries → Reconcile CRM follow-up**. The CRM receipt prevents recovery from sending another confirmation after an earlier CRM commit.

The administrator recovered that submission on Worker version `3b378f42-4475-4e7a-8eaf-c6202892357d` (code `1bcf99a1`, all 17 bindings retained). A direct database check found one matching existing contact, one receipt, one received communication and one Open Lead Inquiry activity. Both records linked to that contact. The note retained the consent and original page path. Builder reported **Workflow completed** after the mail provider accepted the confirmation. The recipient confirmed that the matching message arrived in the Junk folder. This completes the single-submission delivery test. The reason for junk placement is unverified.

Workspace type checks, builds, the live-layout inquiry fixture, the single-layout publication UI tests and the deployment artifact checks passed. The fixture covers concurrent duplicate submissions, cross-tenant access, cross-origin reconciliation, refusal to replay arbitrary HTTP workflows and suppression of duplicate confirmation sends. The Worker bundle measured 987.1 KB gzip.

## Inquiry placements, 2026-11-28

The six template layouts and the standalone inquiry page use the same footer menu revision (`15b2753e3666…`). The Menus preview action still requires a whole-site version. On this live-layout installation, Builder's **Page Settings** shared-menu control and single-layout publication applied the shared change.

Anonymous requests checked the homepage, Explore, Blog, Washington State University, Advertising, a Rutgers Camden article and the standalone inquiry page in English and Arabic. All 14 returned HTTP 200 with `Cache-Control: no-store`. Footer links retained the visitor's language. Each detail page and the standalone page contained one submission form with a ticket. This placement check used reads only. The earlier CRM receipt remains the sole production test submission.

At the initial placement check, the Arabic forms still displayed English labels. The localization verification below supersedes that finding. Mail delivery to arbitrary applicants and inbox placement remain open.

Builder previously reported a save error after the server had already committed the page. The console now handles the generated client's Axios response and surfaces the server's conflict reason when a save is rejected. Three regression checks passed. Workspace type checks passed and all packages built, including a successful retry of the Cloudflare packaging step after a local file lock. Worker `c8931013-5072-4629-9a04-de0c7262f51f` serves commit `8c92c1a0` with all 17 bindings. The signed-in console confirmed **Page saved** when adding site navigation to the standalone inquiry page. The reviewed page was published and all 14 public checks passed again.

## Bilingual inquiry forms, 2026-11-28

The published Institution detail layout places its existing Form and Street address in one Builder column, with the form first. The public layout retained the original form and workflow. In **Translate saved page**, the operator saved 11 Arabic strings for each of four Form components. These cover the heading, submit button, seven field labels including consent, and both contact-method choices. Form field names and the submitted values `Email` and `WhatsApp` remain stable across languages.

Anonymous GETs verified the standalone inquiry page reached from the footer, Dominican University of California, Washington State Advertising and the Rutgers Camden carbon-monoxide article in both languages. All eight returned HTTP 200 and `Cache-Control: no-store`. Each contained exactly one enabled form with a submission ticket and all 11 expected strings. The two institution pages rendered the form directly above the address. Arabic pages rendered RTL. The homepage footer links led to the matching language in both cases. The shared Arabic footer navigation caption still reads “Submit an inquiry.”

The production Worker version is `39d819ff-eecb-46f0-ada6-6edf51de2b84`. All 17 bindings passed the deployment parity check. The final rebuild with label escaping enabled reproduced the deployed Worker SHA-256 `8dd18886560afa43b77735dc3ffe543815dcb71572b879ed1eebc30810b7c828`. The local public form and translation preview gates caught three and five deliberately introduced faults respectively. Verification created no production CRM submission or confirmation email.

## Form designer verification, 2026-11-28

Worker `7d9f5aa9-8283-4e0f-a79d-a35d25c3f69c` serves `ccd7f35c` at 100% traffic. Its 17 deployment bindings matched the prior version. The production console asset matched the staged build byte for byte.

In the signed-in Builder, opening First name on the canvas and Last name in the sidebar led to the same field details. In a temporary draft, a minimum length of two reached the rendered input. With both name fields set to half width, desktop placed them on the same row and mobile stacked them. Moving First name down from the sidebar and back up from the canvas updated both surfaces. Actions → On submit → Edit action showed the existing Inquiry follow-up · Studygram DB workflow pinned to Version 1. The temporary tab was closed without saving or publishing the page.

Anonymous GETs verified all four published placements in English and Arabic, including 11 localized strings per placement, stable choice values, field widths, the enabled button, the submission ticket and no-store HTML. The institution form preceded the address in both languages. No production submission or email was triggered. Existing fields retain their published full widths until edited.

Workspace checks and builds passed. The form editing, public rendering, inquiry processing and translation preview tests passed. The public form mutation gate detected all three introduced faults and passed after restoration. The translation preview gate detected all five.

## Institution Program picker, 2026-11-29

Study-in-USA is serving Worker `dcf28e6e-3ea7-418c-89dd-2fb51ef4b640` at 100% on Workers Free. Its console matched the local build byte for byte. All 17 deployment bindings matched the prior version. The implementation commits are `4e9558dc`, `97cef3ed`, `f83dd6ea` and `3df11dda`.

Only the institution layout was republished. Its optional Programs field reads the existing **Programs at this institution** list. The live setting is **Multi select** with **Allow Other**. In Builder, open the institution Form, click **Programs**, and use **Selection** to switch modes. The original seven keys are present. The Actions dialog confirmed **Inquiry follow-up · Studygram DB** pinned to version 1. No production inquiry was submitted.

| Read-only production check | Result |
|---|---|
| Dominican University of California | 3 programs plus Other in English and Arabic. All three program titles had saved Arabic translations. |
| Washington State University | 248 programs plus Other in each language. Both languages returned identical IDs. Neither institution offered the other's records. The Arabic route retains source titles where no current translation is available. |
| Interaction | Selecting two programs and Other showed the localized text prompt. Deselecting Other hid it. English and Arabic private single-select previews showed the same three Dominican programs and Other with submission disabled. Builder was saved back to multi-select. |
| Existing placements | Standalone inquiry linked from the footer, institution, program and article returned 200 and no-store in both languages with enabled controls and a submission ticket. |
| Isolated submission | The real submission route rejected an unlisted ID. Its pinned workflow received the selected IDs as an array and the Other response as a separate string. Concurrent retries produced one fixture delivery. |

The initial large-institution read exceeded the configured query page size. The resolver now reuses the first page and respects the source page size for subsequent reads. Arabic translation of detached option labels also tried to apply ordinary layout chrome. The label reader now limits its result to the requested fields. Both cases have regression coverage.

The shared Form field dialog supports database and inquiry fields. Both reuse the same field heading, inclusion control and canvas ordering behavior. Database Edit submits to the update route. Date bounds and selection counts are validated on the server for authored inquiry fields. Workspace type checks and builds, seven console tests, live-layout and inquiry fixtures passed. The public-form mutation suite caught three injected faults and the translation preview suite caught five.

### Outstanding platform work

The subsequent delivery and its adapter coverage are recorded below.

## Transactional record forms and dependent choices

New Create/Edit table selections configure the shared Form field editor. On an existing database form, open General and choose **Configure transactional record form** to review the conversion before publishing. The target uses the datasource’s public PostgreSQL tables or SQLite tables. Edits match the current page collection and one primary key. An administrator signs in to write. Options can require a single or composite database unique constraint for Create. Any field used in that constraint must be included and required. An edit writes fields changed by the operator.

The first authorized record save provisions receipt and outcome tables in the destination. PostgreSQL places these in the private schema `frontbase_private`. SQLite requires a runner with atomic batch support. A destination without this capability, the necessary privileges, or a supported key refuses the operation. The receipt contains a submission ID and digest. The encrypted Frontbase receipt holds the authorized form input. **On submit** pins a published workflow version. After a write, lost acknowledgements and failed follow-ups can be recovered from workflow history. An HTTP destination must honor **Idempotency-Key** before enabling retries on a single HTTP action. Workflows with uncertain external effects stay available for review.

Single and multi-select fields can use manual options, an existing page list or a Saved View. Authors choose the ID and label columns and optionally match a parent field to a source column. Server reads retain the view filters and exposed-column policy. Changing the parent clears old selections. Form fields also support an equality-based visibility condition. Phone numbers are normalized to E.164. Prices, whole-value text masks and localized validation feedback use the same authored rules. Image fields accept PNG and JPEG. File fields additionally accept PDF. Attachments are encrypted in an explicitly selected private bucket. The individual limit is 512 KiB and the whole request is capped at 1 MiB. Configure object retention independently of Frontbase’s 30-day receipt expiry.

SQLite fixtures cover concurrent creates, duplicate-key rollback, edits, missing records, lost acknowledgements and retrying the workflow without saving the record again. PostgreSQL ran an additional isolated PGlite transaction check. Chrome exercised the dependent picker, Other, conditional fields and translated mask feedback at 390 and 1280 CSS pixels in both languages. The Worker phone metadata retained upstream parsing and validation results for 980 cases.

**Study-in-USA release verification (2026-11-29).** Worker `26fccf8c-b13b-4d48-a212-b037ed910817` promoted to 100% traffic from `dcf28e6e-3ea7-418c-89dd-2fb51ef4b640`. The tested executable corresponds to `d2ce1049`. All 17 deployment bindings matched the previous version. The artifact measured 1,018.9 KB gzip against the 1,024 KB project budget. The hosted console asset matched the build. Health returned 200 and anonymous administrator identity returned 401.

Chrome verified the standalone inquiry linked from the footer, the Dominican institution, Advertising and a blog article in both languages at 390 and 1280 CSS pixels. All 16 checks saw the accessible form and submit control. Each page returned `Cache-Control: no-store`. The browser recorded zero write requests. Additional reads checked labels, consent, the submit button, Arabic RTL and the institution form’s position above the address. The two institutional Program lists returned 3 and 248 eligible IDs respectively, plus Other. IDs matched across languages and differed between institutions. The production inquiry workflow and placements kept their existing configuration.

Workspace checks and builds, seven Builder tests, the public-form mutation gate, compatibility security suite, published-inquiry regression, Saved View and attachment checks, and isolated record/workflow recovery checks passed. The conformance inventory reported 252 of 334 surfaces measured with 76 differential cases differing; this release does not establish full platform parity. Record writes were exercised on isolated SQLite and PostgreSQL datasets. Hosted provider write credentials, production attachments and CRM submissions were outside the live check. Edit matching in this release uses one primary key and the current page collection. Alternative match predicates and native D1 REST transaction support remain outside that verified path.

## Scoped Edit matching and inquiry presentation

On 2026-11-29, Study-in-USA promoted Worker `31eab5f7-4dad-4cc8-9b09-9829d5ba6f60` at 100% traffic. The previous Worker was `26fccf8c-b13b-4d48-a212-b037ed910817`. All 17 bindings matched. The release build for `b779ebfd` measured 1,020.3 KiB gzip against the project budget of 1,024 KiB.

**Record edits and retries.** Builder’s existing filter editor now lets authors add conditions to the signed current-record match. The server validates filter columns against the destination schema, binds values and checks the predicate at write time. An Edit needs the signed-in administrator, matching collection and current primary key. A failed match rolls back the destination receipt. The D1 REST runner sends all statements in one batch. An uncertain acknowledgement is resolved from the receipt in the destination database.

Two disposable Cloudflare D1 databases were created and removed for the hosted proof. Two rows shared the matching department. A trigger recorded exactly one update to the selected row after a lost acknowledgement and retry; the adjacent row retained its original value. A rejected condition left no receipt. Concurrent Create attempts and a further retry produced one new row. Anonymous rejection and post-save workflow recovery also passed in the isolated route test.

**Production forms.** The standalone page and institution, program and article detail layouts were saved and published individually through Builder for both locales. First and last names have half width, the phone field uses a country selector defaulted to Kuwait, and the institution Program selector is disabled with its configuration retained. Each form retains its pinned inquiry workflow. The form’s Options tab shows origin and form validation and the shared 60-per-minute submission limit. Its new honeypot is enabled. The isolated route test rejects a filled trap without creating a contact.

Chrome checked all four public placements in English and Arabic at 390, 768 and 1,280 CSS pixels. All 24 checks passed with page HTML marked `no-store` and zero browser write requests. Switching Kuwait to the United States changed +965 to +1. In the tablet Builder canvas, the stacked form and About card both measured 691.38 CSS pixels wide with a white surface. The Arabic institution form displayed translated field labels and the country selector had the accessible name «الدولة أو المنطقة».

Workspace checks and builds, eight Builder tests, three public-form mutation cases, the compatibility security suite, record and workflow retry tests, and the conformance inventory ran. The inventory continues to report 252 of 334 measured surfaces and 76 differential cases differing. Existing platform-wide parity gaps are tracked separately.

## Remaining Form work

The four Study-in-USA inquiry placements are live in English and Arabic. The institution Program choice is disabled at the owner's request. Its Saved View and translations are available if the owner enables it again.

| Follow-up | Completion evidence |
| --- | --- |
| Qualify other hosted write adapters before extending the support claim. | Repeat the one-row Edit, failed match, concurrent Create and lost-response tests on disposable hosted PostgreSQL/PostgREST and remote libSQL destinations. Hosted D1 REST already passed. |
| Close the remaining Builder design decisions. | Edit filters currently narrow the signed page record. A form that locates a record from filters alone needs a separate authorization design. Field visibility currently compares against a literal. Add Liquid-backed condition values if the broader authoring requirement is retained. |
| Check confirmation-email deliverability when the owner resumes that work. | The recipient confirmed delivery to Junk. Inspect authentication and delivery headers from that message before changing sender configuration or sending another inquiry. |

Program prefilling and dependent Institution → Program choices on other inquiry placements remain optional site changes. The [program detail application plan](wordpress-pilot-application-draft.md#december-1-plan-for-program-detail) covers a separate multi-step form and workflow using the current program and its live intakes. The [consultation booking plan](booking-for-x-consultation-form-20261201.md) reuses the Form and adds Builder-managed schedules, a visitor-time-zone appointment picker, and native booking records ahead of third-party calendar integration. The [framework release plan](frontbase-public-release-finalization-20261024.md) tracks broader release qualification.

## December 2 form protections

- The form endpoint reserves a site-wide limit of 60 submissions per minute. Cloudflare supplies the trusted visitor address for a separate 12-per-minute limit. Availability reads have their own 30-per-visitor and 60-per-site limits. The stored visitor keys are derived from the site and deployment secret. Hosts without a trusted visitor resolver still enforce the shared limit.
- **Settings → Security → Bot Protection → Require Turnstile on public forms** controls the challenge. The server checks the provider's verdict, hostname and action before accepting submissions. Each retry obtains a fresh token.
- Documents enter a private, encrypted quarantine. A rejected document or unavailable scanner stops the entire upload before it can create an application or start a workflow. Staff downloads require a clean scan. The private R2 bucket expires objects left behind in its quarantine prefix after one day, without applying that rule to accepted documents.
- In the workflow canvas, add **Form submitted** as the entry node, publish the workflow, then select the published version under **Form → Actions → On submit**. The Form shows its typed field paths. The workflow receives validated fields and, where applicable, document metadata or the booked appointment. The existing inquiry workflow versions remain pinned.

The [scanner service contract](../../examples/form-scanner/README.md) documents the authenticated ClamAV adapter. Isolated checks covered clean and rejected documents, scanner downtime, missing and replayed Turnstile tokens, one workflow dispatch for concurrent retries, and SQLite and PostgreSQL visitor counters. Chrome checked the application and booking flows in English and Arabic at 390 and 1,280 pixels, with synthetic input and a controlled Turnstile fixture.

Study-in-USA serves Worker `d9ebdeb9-6038-49c6-8a89-62e251af7277` from `9b848cda` at 100% traffic. Previous version `60f2f871-2565-485c-a77a-629fe3101e3f` is the rollback point. The 18 existing bindings were preserved and four scanner and Turnstile bindings were added. The Worker artifact weighed 984.6 KiB gzip against the repository's 1,024 KiB budget. The dedicated HTTPS scanner refused an unauthorized request and cleared a synthetic file. A local ClamAV database also rejected a harmless file with an isolated test signature.

The deployment preview rejected a missing token in English and an invalid token in Arabic. An isolated Worker reproduced why the first preview's provider call failed. Its compatibility date did not support the Fetch `error` redirect mode. Both outbound protection clients now explicitly refuse redirect responses using `manual` mode. The temporary Worker and the local ClamAV and PostgreSQL test containers were removed after verification.

Production checks confirmed health, the English and Arabic homepages and detail pages with `no-store`, correct console and hydration artifacts, a private document bucket, and an authenticated inquiry inbox. Successful form submissions used isolated test data. No production inquiry, application or booking was created during verification.

Cloudflare version and alias previews are disabled for the production Worker because older versions share the same database and could accept submissions under their previous rules. The main URL remains enabled. The old version URL and the test alias stopped serving traffic, and the production health and Turnstile checks passed again. Keep `preview_urls = false` in future Study-in-USA production uploads and use isolated state and storage for version testing.

The EasyPanel scanner now runs as `frontbase/calmav`. Its [OpenAPI document](https://frontbase-calmav.4ky7uo.easypanel.host/openapi.json) describes the public specification route and authenticated file scan. The Worker still calls its original scan URL, which EasyPanel now routes to `calmav`. The old Compose service is stopped and retained as a rollback configuration. Both hostnames cleared a synthetic PDF after the cutover, an invalid token returned 401, and production health and Turnstile configuration passed on the existing Worker version.

### Bucket upload security

- Add or test a **Malware scanner** in **Settings → Connected Accounts**. The HTTPS scan endpoint and bearer token are stored in the existing encrypted account vault.
- In **File Storage**, open the private bucket’s actions and choose **Upload security**. Saving an assignment first sends a synthetic PDF to check the connection. On a self-hosted installation, **Use deployment scanner** imports the existing connection server-side. Unassigned buckets can still use the deployment scanner.
- In **Builder → Form → Upload field**, selecting a private bucket shows the effective policy and links to its settings. Review and publishing report an upload field that lacks an available scanner. Submissions require a clean scan from the selected scanner, even after publication.

Workspace checks and builds, the live-layout suite with isolated English and Arabic Chrome form checks, six storage UI tests, three public form draft mutations, the full-host form protection test, and the compatibility security and database-security suites passed. The compatibility inventory reported 252 of 334 operations measured and 76 existing differential cases. Five guarded HTTP and dispatch mutations passed before the unrelated legacy password-reset mutation stopped at a stale compiled-file reference.

Study-in-USA serves `df17fa34-a56d-4b86-8e9f-87bb291b20e1` from `fe44cbf3` at 100% traffic with all 22 bindings. Cloudflare’s deployment API confirmed the active version after the upload command's promotion readback reported an error. The deployed console matched the built asset. Health, English and Arabic home and detail pages, private storage access, and the Turnstile configuration passed. Public HTML returned `no-store` and Version URLs remained disabled.

In the signed-in console, **File Storage → files → Upload security** adopted the existing ClamAV connection after it cleared a synthetic PDF. The setting persisted after a reload. **Deployment malware scanner** appeared in Connected Accounts and in the Program detail application form’s **Upload documents** field. This uses the private R2 bucket `docs`. It did not require publishing a layout or creating a production application. The prior Worker version is `d9ebdeb9-6038-49c6-8a89-62e251af7277`. The deployment scanner configuration remains present for rollback and unassigned buckets.

### Confirmations, workflows and CTA follow-up

The on-screen confirmation belongs to **Form → Options**. The author chooses the email and CRM workflow under **Form → Actions → On submit**. Preserve the recorded submission, workflow pin and saved translations when moving the Options field.

| Workflow | CRM result after Frontbase records the submission |
| --- | --- |
| Inquiry follow-up | Find or create the contact, record the inbound communication and create an inquiry follow-up activity. Keep the existing stable receipt. |
| Application follow-up | Find or create the contact, record the communication, create one CRM application with the verified program and intake, and create an admissions follow-up activity. Keep document access private and tied to the native receipt. |
| Consultation follow-up | Find or create the contact, record the communication and create the consultation activity linked to the committed booking reference. Keep calendar availability and conflict checks in Frontbase. |

Each workflow should send its own localized confirmation after CRM recording succeeds. Reuse the existing organization-scoped contact match by normalized email. Flag ambiguous contacts for staff. Use the Frontbase submission ID to make CRM writes repeatable. Track email outcome separately so retries avoid re-creating records or sending a second confirmation after a confirmed send. The table assumes an admissions application is created by Application. Confirm the desired CRM record if Inquiry or Consultation should also open an admissions case.

The current Inquiry CRM and confirmation actions deliberately accept inquiry events. Application and Consultation already expose typed submission events and can pin distinct workflows. Their Studygram mapping, provider delivery to arbitrary applicant addresses, and the corresponding isolated retry and delivery verification remain open.

Builder's **Styling** panel provides responsive visual styles and CSS declarations for the Form container. Published Form rendering now consumes its authored desktop declarations locally, along with existing breakpoint overrides. CTA buttons have their own separate Builder styling. Field controls, calendar cells, step navigation and the file dropzone still use the shared Form styles and theme.

Booking for X institution layouts generate only Inquiry and Consultation tabs. On Study-in-USA, the saved Institution detail draft was compared with the published Case Western Reserve University page before editing. The scoped private preview comparison showed removal of the Application button, panel and placeholder. The English and Arabic reviews showed the two remaining tabs, then the Institution detail layout was published. Program detail keeps its Application tab.

Application and Consultation share theme-based styling for the progress indicator, program summary, step buttons, upload area and calendar. The Form container can override padding and radius through Builder Styling. The calendar groups wrap according to the available form width. The styling applies to the published forms and their preview.

Study-in-USA serves Worker `2f5b41aa-570a-48c3-a58e-45befdd0368f` from `09ae1f41` with all 22 bindings. Chrome verified the live forms in English and Arabic at 390 and 1,280 CSS pixels. The cards fit both widths and the mobile badge no longer covers the Arabic booking button. The isolated browser passed both submission flows at these widths and locales. Live checks opened the forms and confirmed the two institution tabs while Program detail retained Application. Health, no-store HTML, Turnstile, private storage and the exact console artifact passed.
