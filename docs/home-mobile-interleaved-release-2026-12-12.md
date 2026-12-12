# Mobile homepage card flow - December 12, 2026

The mobile opening now reads: intro paragraph, Cowboy Collection card, next paragraph, editorial card, then the remaining body copy. The desktop sidebar remains unchanged. The homepage's paragraph/heading text rules exclude the nested cards so their existing typography is preserved. Mobile card insets fit the text column without horizontal overflow.

Only the homepage physical HTML is replaced. Existing public pages, data files and immutable assets are retained; newly referenced immutable assets/data files may be added. The saved unpublished Armature v2 route remains excluded. No Worker deployment or new function, SSR route, schedule, request-time API or cache policy is introduced.

Preview and ordinary public checks verify phone/tablet widths 390, 430 and 768 plus desktop 1440, paragraph/card ordering, preserved type, actual image decoding, links and browser errors. An existing SSR route is spot-checked. Only the homepage HTML URL is purged. Git synchronization uses both skip-build markers, followed by a remote/history check; local generated build outputs are outside the fix commit.

## Serving inventory


The homepage remains physical build-generated HTML with zero added Netlify browsing/transaction invocations per day. This presentation-only revision adds zero Cloudflare invocations. Existing Armature tracking adds at most one existing Cloudflare collector POST per eligible click, as recorded in the prior tracking release; no additional tracking operation is added here.

| Existing SSR lane / route | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId` and lowercase parameter alias | Data Swapper preview `no-cache`; production perimeter private/no-store/no-cache. Certificate source has no explicit override; authenticated effective policy was not remeasured. | Existing Wayne-only lane, no added volume. A complete measured daily budget is unavailable; the prior partial-day zero observation is not a daily total. |
| `/api/cart/quote` | SSR source `no-store`; ordinary public endpoint retains its existing 410 perimeter response and one-hour cache. | Normal checkout uses Cloudflare commerce: zero expected normal checkout calls. Direct traffic is unmeasured. No added calls. |

All 29 existing Netlify function names, routes and runtimes are retained. No catch-all SSR route is introduced. The existing Cloudflare analytics admin lane remains manual and no-store; its daily volume was not remeasured.


## Confirmed release

Published deploy `6b1d578520d74f45c2d60bc9`. All 28 local build stages and pricing guard passed in 160.83 seconds. Preview and ordinary post-purge mobile/desktop checks passed, including widget fonts and the existing SSR spot-check. Only the homepage HTML URL was purged. [Live evidence](home-mobile-interleaved-live-2026-12-12.json). The Git/Netlify skip-build verification receipt is in ignored `tmp/home-mobile-interleaved-release/git-sync.json`.
