# Armature tracking release - December 11, 2026

Published the approved tracking and article hero treatment. Editorial-widget image/button clicks are distinguished between the homepage and Wild West page, with Art of the West tracked separately. The Armature page distinguishes its five magazine links and onward K4 destinations, including artwork chapters and essays. The Analytics V3 Armature panel reports page views and click totals, with expandable link details. Counts include repeat clicks and are not unique visitors or an attributed conversion funnel. Historical click destinations are unavailable.

The hero has a rounded 2px border matching the header's `rgb(122, 102, 94)` brown, plus a subtle shadow. Copy, links and visibility remain as approved.

## Deployment and validation

- Full site build: all 28 stages and the pricing guard passed in 166.36 seconds, including SSR/static-output, merchant and image checks.
- Analytics Worker deployed first using saved Wrangler OAuth and explicit `wrangler.analytics.toml`. Uploaded/deployed messages and current version ID confirmed success: `f49cd11e-eec2-40d3-b46d-f5e418942fdf`. Only the command process's inherited token variable was cleared; saved credentials and environment files were not changed.
- Netlify deploy: `6b1c997fc75cc5e34c95691e`, published December 11 at 7:50 p.m. Eastern. Previous deploy: `6b1c80afb5cefcb0a451736a`.
- Three physical public HTML files changed: homepage, Wild West and Armature. All unrelated published pages and existing immutable assets are preserved. The alternate Armature draft is excluded. Existing deployment packaging metadata was regenerated.
- Preview and ordinary post-purge public checks passed across five desktop/mobile cases, verifying 27 click events per run. Every test analytics request was intercepted; no test click records were written to production. Images decode, links retain their destinations, the hero rule matches the header, and there is no horizontal overflow or browser page error.
- Homepage menu fits on desktop/mobile. Existing SSR spot-check: preview admin shell 200, unchanged production perimeter 403; the cart endpoint retains its existing 410 response. The Cloudflare dashboard retains its unauthenticated 401/no-store boundary; authenticated live report contents were not read. Local SQL/renderer tests and the deployed version verify the panel implementation.
- Purged exactly five explicit URL forms: homepage, canonical/trailing-slash Wild West, and canonical/trailing-slash Armature. One successful batch; no image or whole-site purge. Verification used ordinary public URLs.
- Existing manual Analytics V3 Update processes new click rows. No migration, summary reset, new endpoint or schedule was introduced.

Evidence: [live checks and deployment records](armature-tracking-live-2026-12-11.json). The credential-free purge receipt is `.netlify/armature-tracking-page-purge.json`; detailed browser evidence and build logs are in ignored `tmp/armature-tracking-release`.

## Serving inventory

The three affected pages remain physical build-generated HTML. Added Netlify browsing/transaction invocations are **0/0 per day**. The only new tracking traffic is one existing Cloudflare collector POST per eligible click, without an extra pixel or polling. For C eligible clicks/day, additional Cloudflare collector invocations are at most C x 1 = C/day. Actual visitor click volume has not yet been measured. Existing Cloudflare image traffic and admin report/update requests are unchanged and are not blended with the Netlify meter.

The Netlify inventory retains all 29 existing function names, routes and runtimes:

| Lane / route | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId` and lowercase parameter alias | Data Swapper preview `no-cache`; production perimeter private/no-store/no-cache. Certificate source has no explicit override; authenticated effective policy was not remeasured. | Existing Wayne-only lane; no added volume. A complete measured daily budget is unavailable; an earlier partial-day zero observation is not a daily total. |
| `/api/cart/quote` | SSR source `no-store`; ordinary public URL retains its existing 410 perimeter response with its one-hour cache. | Normal checkout uses Cloudflare commerce, so zero expected normal checkout calls to this Netlify endpoint. Direct traffic is unmeasured. No added calls. |

No catch-all SSR route or cache-policy change was introduced. The existing Cloudflare analytics admin lane remains manual and no-store; its daily read/update volume is unmeasured. No Git commit or push was performed.
