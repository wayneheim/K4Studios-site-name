# Armature menu and link correction — December 11, 2026

This release corrects the shared Essays & Writings dropdown on existing public pages, removes duplicate singular-title Blog references from Bio, Narrative Vacuum and News/Awards, moves the Narrative Western Art inbound statement immediately below its subtitle, and removes the approved Google commentary sentence.

The older Blog article remains available at its original URL. The homepage teaser and carousel content are preserved.

## Static release scope

Existing physical public HTML files receive an early static import map pointing existing navigation imports to corrected immutable navigation-data modules, plus a small menu-fit stylesheet. Existing JavaScript assets remain unchanged. The menu label fits on one line on desktop and mobile. No request-time loader, new function, schedule, cache policy or Worker is introduced. Public browsing of these HTML/data files adds zero Netlify function invocations.

Preview file audit, browser checks, publication record and explicit URL purge results are recorded with this release. The ordinary public URLs are checked after purging; cache-bypass queries are not used for release confirmation.

## Remaining SSR inventory

The existing 29 function names, routes and runtimes are retained; backend bundles are repackaged through the normal deployment CLI.

| Lane / route | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId` and lowercase parameter alias | Data Swapper preview: `no-cache`; production perimeter: private/no-store/no-cache. Certificate source has no explicit override; authenticated effective policy was not remeasured. | Existing Wayne-only lane, no added volume. A complete measured daily budget is unavailable; the earlier partial-day zero observation is not a daily total. |
| `/api/cart/quote` | SSR source `no-store`; ordinary public endpoint retains its existing 410 perimeter response and one-hour cache. | Normal checkout uses Cloudflare commerce: zero expected normal checkout calls to this endpoint. Direct traffic is unmeasured. No added calls. |

No catch-all SSR route exists. Existing Cloudflare delivery and analytics traffic are unchanged and not blended with the Netlify meter. No Git commit or push is performed.

## Confirmed release

Published deploy `6b1c712ea88ee99e75e12ea3` at 2026-12-11T21:59:04.801Z. Ordinary public desktop/mobile homepage checks pass: the shortened label is visible on one line without clipping or browser errors. Bio, Narrative Vacuum and News/Awards return 200 with canonical Armature links and zero old singular-title Blog anchors. The Narrative Western Art statement is outside its collapsed summary. The approved Google sentence is absent.

Purged 9,464 explicit affected HTML URLs in 316 successful batches, plus an earlier 11-URL priority purge. No image or whole-site purge occurred. Preview audit confirms 29 existing function names/routes/runtimes and all pre-existing immutable assets are preserved. [Live evidence](armature-menu-live-2026-12-11.json). This resolves the prior inbound release report's old-navigation limitation.
