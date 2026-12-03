# Study-in-USA program routes and Arabic institution copy

## Program routes

Studygram migration `program_route_slug_storage_20261203` added a nullable `public.programs.slug` with format validation and uniqueness within each institution. The backfill wrote 9,046 slugs for active US programs with public institution parents and empty legacy URLs. The transaction compared fingerprinted rows before and after the updates and would roll back if any field other than `slug` or the normal `updated_at` trigger value changed. All 293 legacy-linked records retained their original URL. Candidates with shared program names use a degree suffix and, where needed, a record-ID suffix. The preflight found zero duplicate release paths and zero collisions with existing program paths.

Builder saves the chosen slug column and `{institutionPath}{slug}/` pattern in Record identity and URLs. Parent paths use the institution's existing canonical route. The program route review published the route setting using the existing page artifacts. The USA Programs Saved View retains the country and record exclusions, and admits records with either a nonempty legacy URL or an active status and a slug.

Live browser checks confirmed 9,339 records and the second page in English and Arabic. The original Advertising URL passed private review in both languages and the new Diploma in Audio URL passed public detail, search, card link and canonical checks. All 779 program sitemap shards returned 9,339 distinct paths per language, including the exact paths for all 293 legacy records, with zero failed shards.

## Arabic institution copy

Explore reuses the published Arabic tagline on cards when the card Summary and detail Tagline bind to the same source column. The former Summary translation is still available as a fallback. Reads use current source fingerprints and the existing tenant-scoped translation heads.

The review corrected changed numbers and units, dropped sentences, broken HTML entities and mistranslated names before each save. Publication used the signed-in editor's Arabic record fields, leaving English source fields and URLs out of the writes. Of the 525 draft fields, 56 were corrected, saved and verified across 19 institutions. Another 469 require review. Academy of Art and Adelphi, the two earlier pilot records, also passed live verification. The checks covered Arabic search, localized Explore cards, unchanged detail links, and comparisons against the captured English names, taglines and overviews.

The 19 reviewed records are Adelphi University – Shorelight Pathways, Albion College, Alliant International University, Alma College, AMDA College of the Performing Arts – Shorelight Pathways, American Collegiate DC, LA and Live, American English College, American University – Shorelight Pathways, American University, Arizona State University, Arkansas State University, Atlantis University, Auburn University at Montgomery with and without its Shorelight Pathways listing, Auburn University with and without its Shorelight Pathways listing, and Augustana University.

## Deployment

The active Study-in-USA Worker is `9c203d88-fa9c-4a07-ad0c-dae95306f0a1` from `43d81425`. All 22 bindings were verified against the prior version. The English and Arabic smoke checks passed with uncached HTML. The unchanged console shell and assets were verified by exact bundle identity. The prior Worker version is `5ffb4906-9875-412f-8d30-56cb04abbc24`, which also supports the published program route setting.

The first deployment check reverted after the console HTML returned an older bundle name. A bounded retry of the exact artifact check succeeded on redeployment. Later, two Arabic record batch saves returned HTTP 409. The editor now avoids rereading unrelated list selections when rechecking source fields. The two edits were submitted successfully after this rollout.

Workspace builds and checks, the directory-layout mutation gate, and the live layout, translation and frontend editor suites passed. A direct HTTP pagination probe did not reproduce the hydrated list's navigation. Browser interaction subsequently confirmed page 2 in both languages.
