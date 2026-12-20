# Gallery Editor Pro mark/series persistence — December 19, 2026

Wayne expanded the original editor-local packet to authorize publishing the current gallery data edits to the live Netlify site, and requested a dev restart after upload. Implementation changes are confined to GalleryEditorPro and its browser regression tests. No site template, function implementation, cache policy, schedule, Worker deployment, or credential configuration was changed.

## Findings and root cause

The shared fault is **cached registry reads through editorpro-dev**, not failed writes: Cloudflare returned the ordinary classification URL as a `HIT` more than 3,000 seconds old even though its response said `no-store`; a timestamped URL returned `MISS` and the correct saved OIM values. The cached snapshot already contained OIM for all three December 17 “Change of Seasons” copies, but still contained the December 8 Scout values for i-LJqNMfd and i-DmX6WnR. That directly explains why earlier records appeared to persist while the newer edits reverted on reload. The full series-registry read was also a cached `HIT`; rehydrating tiers/exclusions from that unversioned snapshot can replace freshly saved choices, which accounts for the same reset mechanism in Defect 1. The exact December 17 request trace is unavailable, but both paths had the same stale-read flaw. Restarting first was performed, and local checks passed, but a restart alone did not clear the editor host’s cache. The fix gives classification and full-series admin reads fresh timestamped URLs, including the sync dialog, without changing endpoints or cache rules. Separately, Save Series Data updated the saved baseline without reconciling dirty fields/session acknowledgement; the fix now clears only successfully saved series changes while preserving pending copy.

Marks are saved immediately to `contentClassificationRegistry.json`; tiers and exclusions are saved to `seriesRegistry.json`. They are intentionally separate from gallery text patches. A mark therefore does not need to increment Save All. Added explicit Saving/Saved/Failed feedback in regular and Turbo views, plus protection against overlapping mark writes. Gallery files and Title/Story serialization are unchanged by this fix. Freshness changes apply only to the existing admin live-data lane.

## Acceptance evidence

| Check | Result |
| --- | --- |
| i-LJqNMfd and i-DmX6WnR, Scout→OIM, full reload, dataset away/back, another full reload | Both OIM pressed, Scout off, badge “OIM · Human.” |
| i-6NQ6hQZ Foundation toggle and 20×24 exclusion, Save This Image | Preserved after reload; queue zero before and after reload. |
| Same record, Save All | Preserved after reload; queue zero before and after reload. |
| Same record, Save Series Data | Preserved after reload; queue zero before and after reload. |
| Series-only save while Title/Story remain pending | Copy remains queued; single-image save then reload preserves the exact supplied text, including punctuation, line breaks, backslash and backticks. Uses in-memory fixture records. |
| Test cleanup | Original i-6NQ6hQZ registry entry restored exactly; real Western Narratives Color gallery file byte-identical to the pre-test backup. Both affected December 19 records left OIM ON / Scout OFF. |

All mark/series acceptance sequences were repeated successfully through the actual authenticated **editorpro-dev** host, including all three save buttons and full reloads. The new series acknowledgement browser regression failed before the code fix and passed afterward; fixtures also simulate cached classification and full-series responses to protect the freshness fix. All **35 editor checks** and **10 publication checks** passed. Browser verification was automated; no independent Scout-agent sign-off is claimed.

Evidence is retained in the ignored `tmp/editor-marks-dec19/` directory: pre-test backups, `step0.json`, `acceptance.json`, `tunnel-acceptance.log`, `registry-cache-evidence-final.log`, reload screenshots, `editor-regressions.log`, and `release-regressions.log`.

## Publication

The gallery-data build passed **all 28 stages** in 246.86 seconds, including pricing parity, canonical-host, public checkout links, static collections/theme views, Expedition pagination, five-path SSR routing, and all 9,126 eligible Merchant variants. The final editor-freshness build also passed all 28 stages, in **153.95 seconds**. Retained prior hashed assets for cached HTML: 2,105 added from two deployed sources for the first release, and 2,180 restored from the local verified asset snapshot for the final release. Build-output browser checks loaded real photographs and OIM badges on the three reported artworks, plus a real Expedition photograph from its preserved SmugMug URL; no attempted Netlify function requests occurred.

The first upload launch stopped before publication because an obsolete optional `/__k4exp` proxy assertion was mistakenly enabled. Automatic approval review rejected disabling it without supporting evidence. Read-only checks then proved the current configuration and direct R2 snapshot edge handler unchanged from HEAD, and the ordinary public Expedition page matched the current R2 revision. The serving-preservation proof is `tmp/editor-marks-dec19/serving-preservation-proof.json`. No routing or cache setting was changed to resolve the launch issue.

The gallery-data release became live at **5:00:19 p.m. EST** (`2026-12-19T22:00:19.619Z`), deployment `6b26fdbbee0997565125ba24`, replacing `6b1f5160b484c271deb9179a`. Netlify confirmed completed upload and “Deploy is live!”; the current published version was independently read back. The initial release purged 17 explicit public release-data URLs and 1,745 affected public page URLs in 59 confirmed batches, using the existing scoped release publisher and dedicated local DPAPI page-purge credential. No whole-site or image purge occurred. Ordinary public browser checks verified the named artworks’ OIM badges, real photographs and saved Title/Story, an Expedition’s real SmugMug photograph, and exact JSON read-back of published series, Engrained, search and pricing data. The editor backend was restarted after upload.

The final editor bundle became live at **5:12:12 p.m. EST** (`2026-12-19T22:12:12.231Z`), deployment [`6b2700c7965be619d1ccbd98`](https://app.netlify.com/projects/k4studios/deploys/6b2700c7965be619d1ccbd98). Uploaded 7,597 files with the existing 29 functions and three edge functions; one function bundle and one edge bundle changed, and no functions were added. Netlify’s completed-upload/live messages and the current published metadata independently confirmed success. PowerShell reported warning-related nonzero statuses; successful builds/deploys were not retried on that basis.

After the final upload, refreshed the 17 release-data URLs and the same 1,745 explicit affected page URLs in 59 successful batches. Across both publications this is 3,490 page-URL purge operations over 1,745 distinct URLs, not a whole-site purge. Existing browser copies can retain HTML for the established 24-hour TTL; the ordinary network URLs were checked after purging. Final public browser checks passed: all three named artworks show OIM and their saved Title/Story, real artwork and Expedition photographs load, published series/Engrained/search/pricing JSON matches the final build, and zero page errors or Netlify function attempts were recorded. The dev backend was restarted again after the final upload, preserving the editor tunnel and its credentials.

Final read-back through the restarted **editorpro-dev** host passed: both i-LJqNMfd and i-DmX6WnR remain OIM pressed / Scout off, badge “OIM · Human,” with **Save All Changes (0)** after full page reloads. Fresh registry requests were Cloudflare cache misses. The test series entry was independently compared with the original backup and matched exactly; the real gallery file remained byte-identical to its pre-test backup. Final receipts/logs are `release-receipt.json`, `deploy-final.log`, `build-final.log`, `final-public-verification.log`, `final-editor-verification.log`, `tunnel-after-restart.json`, `live-browser.json`, and `.netlify/editor-marks-dec19-final-page-purge.json`. No Git commit or push was performed.

## Closing serving inventory

Public gallery/artwork/collection pages are physical HTML/data files generated by the build and served with zero Netlify function invocations. Public gallery HTML retains the existing full-day cache policy, `public, max-age=86400, must-revalidate`. No new public SSR route, short TTL, request-time rendering API or schedule was introduced. Added daily Netlify browsing/transaction invocations: **0/0**. Added daily Cloudflare application invocations: **0**; existing image, analytics, and commerce traffic was not remeasured.

The existing Expedition snapshot delivery is unchanged: saved R2 HTML delivered through Netlify Edge, `public, max-age=0, s-maxage=60, must-revalidate`, no stale-while-revalidate; the complete built snapshot remains the cold-edge fallback. SmugMug freshness still works without a site publish. Existing Cloudflare refresh schedule: 12/hour × 24 hours = **288 scheduled executions/day**, before retries/manual activity. Netlify refresh schedules: **0/day**. Existing Netlify Edge routing uses its separate meter, unchanged and not remeasured.

Exactly five SSR patterns remain, grouped into their existing lanes:

| Lane and routes | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId`, `/admin/print/certificate/:certificateid` | Existing Data Swapper no-cache response handling; prior authenticated perimeter private/no-store/no-cache. Certificate has no explicit source cache override. Effective authenticated perimeter policy not remeasured. | One existing Wayne-only lane; zero added volume. A complete measured daily total is unavailable, not an invented zero or cap. |
| `/api/cart/quote` | Source `no-store`; previous ordinary production perimeter response 410 with one-hour cache, not remeasured here. | Expected normal checkout calls **0/day**, because checkout uses Cloudflare commerce; direct traffic unmeasured, zero added calls. |

Unmatched URLs retain the physical CDN 404 page. Admin live reads and writes retain the standing live-data exception.
