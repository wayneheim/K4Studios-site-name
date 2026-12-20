# Engrained restoration — December 12, 2026

This records the local review before publication. Wayne subsequently authorized the release; see [confirmed production release](engrained-production-release-2026-12-12.md).

Local implementation and build only. Wayne explicitly put publication on hold while making another change. No deploy, cache purge, commit, or push was performed.

The shared Merchant catalog incorrectly included 47 Engrained wood editions and mapped their artwork IDs to linked paper-gallery chapters. Build-time link normalization then rewrote Engrained links to paper URLs with `?print=engrained-…`. The paper chapter showed its image without the wood border, a selected-print strip, paper-gallery navigation, and the shared Merchant purchase dialog.

Engrained is now excluded from Merchant inventory, candidate feeds, shared ProductGroups, canonical link rewriting, and Merchant sitemap rewriting. Generated routing has no Engrained default print selections. Dedicated physical Engrained pages retain their own IDs, photographs, canonical URLs, gallery neighbors, and existing per-artwork size and price.

Compared the order flow with commit `eeca4b4c` from December 1 and the current committed version. The original `EngrainedOrderModal` and `CollectionOrderModal` already contain the intended wood-edition card followed by the existing “Similar work is available as part of…” section and “Explore Other Series” link. Restoring access to that flow repairs the presentation; the shared modal layout and wording were left unchanged. The Engrained artist-proof read uses its existing physical JSON file with normal browser caching.

## Verification

- All 28 focused regression tests passed, including every visible Engrained direct-image payload, individual sizes/prices, stale-map link protection, regular Merchant schema/cart selections, and the public function budget.
- Full normal build passed all 28 stages and the pricing guard in 165 seconds.
- Full Merchant artifact validation passed for 9,126 eligible paper variants, 8,111 published feed records, and 3,485 canonical groups. All existing collection/static/SSR guards passed.
- Compared the generated feed with `HEAD`: exactly 47 Engrained records removed, 8,111 retained records unchanged in every field.
- Browser checked “This Is Where I Stand,” “One Last Look,” and “Under Pressure” at 1440px and 390px. Real wood-border photographs loaded; individual prices were correct; the original order dialog and reverse series link appeared; the selected-print strip was absent.
- At both widths, entry stayed in Engrained; `/all` opened Engrained chapters; inline grid contained Engrained images and returned to an Engrained chapter. No page errors or function requests were observed in these browser checks. Test interception prevented accidental API/function calls.
- All 47 built Engrained artwork pages retain their own Engrained canonical URL and have no shared Merchant selection payload.
- Browser evidence: ignored local `tmp/engrained-browser-results.json` and screenshots. Build evidence: `.netlify/build-pipeline.json`, `.netlify/merchant-catalog-validation.json`, and `tmp/engrained-build-2026-12-12.log`.
- Normal localhost responded HTTP 200 on ports 8888 and 4321 after the build. A duplicate Netlify startup attempt exited because port 8888 was already occupied; the existing listeners were verified without replacing them.

## Serving inventory

Engrained public pages and public data are physical build-generated HTML/JSON served with zero Netlify function invocations. No public API, SSR route, scheduled job, or cache-policy change was added. Added daily Netlify browsing/transaction invocations: 0/0. Added daily Cloudflare invocations from this code change: 0; existing image/analytics and checkout traffic remain visit/transaction dependent and were not remeasured.

The new build's `.netlify/ssr-routing-budget.json` retains exactly these existing SSR lanes:

| Lane / route | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId` and its lowercase parameter alias | Data Swapper: existing no-cache; production authenticated perimeter private/no-store/no-cache. Certificate source has no explicit override; effective authenticated policy not remeasured. | One standing Wayne-only administrative budget; no added volume. Complete measured daily total unavailable. Prior partial-day zero observation is not a daily total or a configured cap. |
| `/api/cart/quote` | SSR source: no-store. Ordinary production URL previously returned its existing 410 perimeter response with a one-hour cache; not remeasured here. | Expected normal checkout calls: 0 because checkout uses Cloudflare commerce. Direct traffic unmeasured; no added calls. |

No catch-all SSR route. Unmatched URLs retain the physical CDN 404 page. Production remains unchanged pending Wayne's publication instruction.

## Subsequent local theme addition

Wayne requested a second Engrained theme, “Landscapes,” containing chapter images 12–20 inclusive. Added `landscapes-engrained` to those nine records in chapter order and registered the theme for section, gallery, and `/all` display. “Lore & Legacy” and existing image metadata were preserved. Exact membership and order were validated against the sorted visible Engrained gallery. Regenerated the existing static-view manifest so the next build includes the new filtered HTML. This data-only addition occurred after the full build recorded above; that build does not yet contain the new theme. Publication remains on hold. No server restart or new functions are required.
