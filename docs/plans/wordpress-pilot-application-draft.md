# Simpler application: reusable authoring increment

The October 10 draft preserved `/apply-2/` and deferred document uploads. The December 1 program detail plan below includes uploads and uses the live program record.

## December 1 plan for program detail

**Start Application** opens the existing Application tab on the Booking for X program detail layout. Use the live program and institution already resolved by the page. The protected form ticket carries the program and parent identifiers. Treat the older `/apply-2/` draft and legacy links as a separate compatibility review.

| Step | Applicant flow |
| --- | --- |
| 1. Confirm program and choose intake | Show program name, degree, institution, country, tuition with currency and billing period when known, and any applicable application fee. Use read-only values from the live records. Require one intake from the program’s offered choices, with no option preselected. Show a year or exact date when the source provides one. A missing fee is unknown. |
| 2. Add documents | Enable multiple files on the reusable File Upload field. Show one row per file with its filename, a required **Document type** dropdown, any configured text fields, and a remove action. Allow more than one file of the same type. Authors can configure required document types. Otherwise applicants can skip uploads and provide documents later, as they could in WordPress. Show the privacy notice before applicants select files. |
| 3. Enter contact details and submit | Collect first name, last name, international phone number, email address and preferred contact method. Reuse the existing form fields and validation. Put any approved declaration and consent beside Submit. Show the application reference and what to expect after recording. |

### File Upload field details

Keep **Maximum file size** (per file), **Accepted extensions**, and **Allow multiple files** in the existing File Upload field details. Show **Maximum files** when multiple uploads are enabled. Use the saved settings to guide the file picker and validate every file on the server, including that its contents match an allowed type. Enable multiple uploads for the application form. Keep its document type options editable and translatable, with stable values shared by both languages.

Add **Fields per file** in the same details screen. Reuse the existing field editor for Dropdown, Short text and Text area with translatable labels and help text, required or optional settings, and text length limits. Frontbase repeats the configured fields for each file. For Study-in-USA, start with the required **Document type** dropdown and an optional **Notes** field. Validate each file’s values against the published configuration, keep them attached to that file through retry and removal, and pass them alongside the private document reference to the application workflow.

Use this order for the application dropdown:

1. International Passport
2. Highschool Certificate
3. Highschool Transcript
4. Bachelor Transcript
5. Bachelor Certificate
6. Master Transcript
7. Master Certificate
8. Language Proficiency Certificate
9. CV
10. Personal Statement
11. Photo
12. Other

### Implementation order

1. **Add optional steps to the existing Builder Form.** In General, let authors name and order steps and assign fields to them. Keep the field editor, validation settings and On submit action. Forms without steps continue to render as one screen. Keep entered values and selected files while moving between steps in the same page. Validate the active step on Next and the full application on the server. Show accessible progress and focus, and localize labels and errors in EN/AR. Provide a single-page fallback for step navigation and explicit upload feedback when the upload interaction is unavailable.
2. **Bind the summary and intake picker to the current record.** Use the existing Builder bindings and normalize choices from the same live field as the intake badges. Check which source field contains the application fee and its currency before mapping it. Store stable intake values with localized labels. Resolve the program and institution via the protected form ticket. Recheck the intake and material changes to displayed fees on submission. If confirmation is needed again, return to step 1 and preserve the remaining answers and file selections. With no available intakes, explain that and offer Inquiry.
3. **Add a reusable multi-document field and private upload path.** The current form accepts one file per field, up to 512 KiB per file and 1 MiB per request. Check representative scans and configure realistic per-file, count and per-application limits. Keep selections in the page until final Submit, then transfer files individually to private staged storage using short-lived authorization bound to the application. Check the chosen document type against published configuration, validate file size and contents, and keep uploads quarantined until they pass the file checks. Reuse the storage adapter and protected download pattern. Give only authorized staff access and expire abandoned uploads. Announce per-file progress and let applicants retry a failed upload without reselecting successful files.
4. **Configure a dedicated application workflow.** Check Studygram’s application destination, required fields and allowed statuses. Configure the pinned **On submit** workflow to associate the contact, record one application with the authoritative program and intake, link validated document references, and create the admissions follow-up. Reuse the existing transaction and receipt patterns so retries produce one application. Store the submission language and consent. Keep files and contact details out of public URLs and telemetry. Email a reference after the commit using an approved sender, and keep files out of the email.
5. **Verify privately before publishing.** Test EN/AR on desktop and mobile with isolated storage, CRM and email. Cover programs with and without a fee, missing or changed intakes, the dropdown order, single and multiple file settings, multiple files of the same type, disallowed and mismatched extensions, configured size and count limits, failed upload recovery, abandoned upload expiry, staff versus public download access, and Back/Next without lost answers. Prove one application and one follow-up after retries. Confirm the existing Inquiry flow and the public Start Application button still work. Verify the live placement after reviewed publication using reads only unless a production test is authorized.

### Local implementation checkpoint

Choose the Program application preset in Builder’s Custom Form mode to create the three steps on the shared Form. Summary values can bind to the existing public program projection, intake choices are rechecked against the current record, and approved Saved View columns can supply values such as the application fee. Map that fee explicitly where the live source exposes it.

Study-in-USA runs the form code in Worker `8e109477`. The signed-in Builder saved the preset in the Program detail Application tab. The private Advertising review confirmed live program and institution details, tuition and seven intake choices, plus the document and contact sections, on desktop and mobile in English and Arabic. The layout awaits publication. Before accepting real applications, configure the dedicated private document bucket, map the application fee if the selected view exposes it and choose the optional admissions follow-up workflow. The synthetic fixture used private test storage and made no production submissions.

The File Upload editor supports maximum size, allowed extensions, file count and configurable fields per file. The application starts with the twelve document types and an optional Notes field. Local submission tests use encrypted private storage and staff-authorized downloads. The current implementation submits files with the form in one bounded multipart request, with an 8 MiB request ceiling. Individually staged uploads, file scanning, automatic abandoned-object cleanup and rules requiring particular document types are open before hosted applicant-document collection. Staff can already review application records through the existing form’s Options tab. The Studygram workflow, private bucket and application summary mappings still need site configuration.

## Implemented boundary of the original draft

The existing Form component accepts optional strict `publicFormDraft` v1 configuration. The existing Form property panel offers **Use public form draft** and an editable field list: title/button label, field labels/types, required switches, add/remove. **Return to database form** preserves the existing database properties. No separate admin or renderer was introduced. Five generic defaults contain name, email, optional phone, preferred intake and message. Consent is an available field type; consumer-approved wording is still required before collecting data.

The engine renders these configurations through its existing data-component dispatch. Labels and titles are escaped, input names bounded and unique, unknown properties refused, maximum 24 fields. Invalid configuration produces a bounded review notice. Types are text, email, phone, long text and consent; no uploads, arbitrary endpoints, hidden authority, destination credentials or canonical-table writes are accepted by this draft contract.

This increment is **authoring presentation**, not a working public submission flow. Inputs/fieldset and the button are disabled; there is no form action, enabled submit or React hydration marker. Copy explicitly says applications are not collected. Temporarily incomplete labels remain editable in the admin without silently resetting the configuration. Legacy database forms and AuthForm are unaffected.

## Next executable work

1. Review and save the simpler layout at the original path through the existing admin. Associate selected institution/program using trusted record context rather than trusting browser-supplied IDs or fees.
2. Implement the existing [D2/D3 recording and submission contract](wordpress-pilot-inquiry-production-contract.md): durable owner-scoped storage, exact-payload retry identity, validation/consent, stale-context refusal and abuse limits. Only then enable visitor input/submission.
3. Connect delivery and prove recorded-versus-delivered states. Real outgoing tests require their existing explicit destination authorization. Keep uploads deferred.

This does not close D1–D5, full-catalog serving, original-route acceptance or cutover. It is generic core authoring machinery; actual field choice, labels, layout, branding and original URL belong to consumer/template configuration. Final packaging review remains pending.

## Source treatment evidence

Protected incident-time export: Explore 133 has empty body but stored `/explore/`, already configured as the directory route. Apply 2495 contains `[fluentform id="3"]` at `/apply-2/`; recovered form 3 is “USA Application”. Jobs 3811 embeds an external careers iframe; Blog 134 references Elementor template 3601. Jobs, Blog and two articles still lack stored paths; slugs/GUIDs are candidates, not accepted original-URL proof. Pathway 2606 still has anomalous `published` source status. No exclusions, source path invention or publication inferred from these facts.

The recovered form has 31 named nodes including a composite name wrapper, eight upload fields and two required declarations. One declaration links to the UK site's terms/privacy. Exact attributes, conditions and source digest are retained outside Git in `remaining-page-form-evidence.json`; no historical applicant data was read or migrated. The saved local state has eight pages and configuration routes `/explore/` and `/blog/`; an existing `/inquiry` review page does not establish `/apply-2/` or submission parity.

## Verification

Final workspace build/check pass. Focused no-code editor tests 2/2 pass. Renderer/schema gate passes (bounds, strict unknown-property refusal, unique names, unsafe names, literal escaping, consent, inert rendering and legacy isolation). Three independent compiling mutations each turn the final gate RED, with restored GREEN after each: remove label escaping, enable the fieldset, change the button to submit. Engine regression suite passes; backend security, strict conformance257/77 across334 operations with zero violations/unreachable and tenant175/175 pass. No-leak built-host check reports zero prohibited symbols. See the audit for warnings and timing/worker limits.

Normal admin creation/save produced `apply-2` draft `bada7b47-783b-41fa-aa90-913d324aa9f2`, with five editable fields and no collection. A fresh private SQLite backup precedes creation; exact comparison proves all eight prior pages and all datasource/settings rows unchanged, new page unpublished. Save and reload show the form; mobile-mode screenshot visually fits, frame body width/scrollWidth418/418. Desktop authoring restored. This does not prove public routing at `/apply-2/`, trusted record context, operational submissions or intended-host parity. Screenshots and state proof remain outside Git.
