# Homepage editorial card tightening and Git sync - December 11, 2026

The homepage editorial widget now has smaller publication names and a smaller Narrative Western Art heading and question, tighter line spacing, less space around the red Explore button, and regular-weight dates: Winter '27 Edition and March/April '26. The compact Wild West variant remains unchanged.

The full repository build passed all 28 stages and the pricing guard in 174.56 seconds. Only the homepage physical HTML and its newly generated immutable assets are released; all other published HTML and prior assets are preserved. No analytics Worker redeployment, new function, SSR route, schedule or cache-policy change is required. The existing Armature tracking remains attached to the same links.

The release is checked in preview and again on the ordinary public homepage after purging that URL. Desktop/mobile checks cover the smaller type, regular-weight dates, image decoding, links, layout and lack of browser errors. An existing SSR route and the unchanged Wild West card are also checked.

## Git synchronization

Wayne explicitly approved syncing all previously published work, including earlier theme/carousel releases, Armature pages and inbound links, both editorial widgets, and analytics tracking. The saved unpublished `src/pages/The-Armature-Beneath-the-Legends-v2.astro` remains local. Ignored credentials, cache files, local build output and temporary release staging are excluded. Candidate files pass a credential-pattern and oversized-file check.

The Git commit uses both `[skip ci]` and `[skip netlify]`. These are Netlify's documented direct-push skip markers: [Manage deploys](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/#skip-a-deploy). Remote history and Netlify deploy activity are checked after pushing to confirm the commit is synchronized and no additional remote build started. The manual deployment remains the published version.

## Serving inventory

The homepage remains physical build-generated HTML with zero added Netlify browsing/transaction invocations per day. This presentation-only revision adds zero Cloudflare invocations. Existing Armature tracking adds at most one existing Cloudflare collector POST per eligible click, as recorded in the prior tracking release; no additional tracking operation is added here.

| Existing SSR lane / route | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId` and lowercase parameter alias | Data Swapper preview `no-cache`; production perimeter private/no-store/no-cache. Certificate source has no explicit override; authenticated effective policy was not remeasured. | Existing Wayne-only lane, no added volume. A complete measured daily budget is unavailable; the prior partial-day zero observation is not a daily total. |
| `/api/cart/quote` | SSR source `no-store`; ordinary public endpoint retains its existing 410 perimeter response and one-hour cache. | Normal checkout uses Cloudflare commerce: zero expected normal checkout calls. Direct traffic is unmeasured. No added calls. |

All 29 existing Netlify function names, routes and runtimes are retained. No catch-all SSR route is introduced. The existing Cloudflare analytics admin lane remains manual and no-store; its daily volume was not remeasured.

## Confirmed release

Published deploy `6b1ca98e00f4841780893396` at Dec 11, 2026, 8:57 PM Eastern. Ordinary live desktop/mobile checks pass after the successful single-URL homepage purge. The Wild West card and all other public HTML remain unchanged. [Live evidence](home-editorial-tight-live-2026-12-11.json). The post-push Git/Netlify verification receipt is retained in ignored `tmp/home-editorial-tight-release/git-sync.json`.
