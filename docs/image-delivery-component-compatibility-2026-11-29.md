# Image delivery component compatibility

November 29, 2026. Review of the proposed named-gallery R2 and WebP migration against the current checkout and representative live pages.

The main website surfaces already request images through shared helpers or `/img/` routes. The migration can be concentrated in shared delivery code, shared components, and a limited set of exceptions. It does not require rewriting hundreds of gallery pages or changing each gallery image record. Updating only the two image URL helpers would nevertheless be incomplete: several shared widgets construct their own URLs.

**The proposed public redirect mechanism needs revision before implementation.** Browser checks establish that the widgets can display WebP after a redirect, but Google Merchant Center explicitly recommends direct image URLs without redirects. For this site, direct `200` image responses should be the default; the Worker can select an R2 object internally. Existing indexed/merchant JPEG URLs must retain valid JPEG responses. Browser WebP selection, fallback before acquisition, and the initial browser-cache transition still need a final shared implementation contract. No R2 serving code or website component was changed during this audit.

## Compression review

Wayne selected independent WebP settings after viewing the aligned JPEG/WebP comparison: quality 60 for `s` and quality 50 for `m`. These are the approved settings for the conversion plan. The local comparison defaults to those per-size values at `http://localhost:4337/` while its preview server runs. No production conversion pipeline has been deployed.

For the sampled artwork `i-ncFcHDM`, `s` is 7,590 bytes at quality 60 and 6,450 bytes at quality 50; `m` is 36,806 bytes at quality 60 and 31,000 bytes at quality 50. These are measured WebP encodings of existing SmugMug JPEGs without resizing, not equivalent-quality guarantees across images or encoders.

## Approved Image Manager controls

The isolated one-image pilot passed real R2 and Worker Cache API checks. See the [pilot report](image-r2-pilot-2026-11-29.md). The subsequent 789-image five-size batch is complete; shared website delivery and the Image Manager popup are implemented and tested in staging/local preview. Production delivery remains unchanged. See the [batch and integration report](image-batch-and-manager-2026-11-29.md) for current implementation boundaries and evidence.

Wayne approved this design on November 29, 2026. The following describes the approved target. Local encoding, selective scans, and the popup are implemented; hosted conversion, automated quota-reset resumption, and actual-view enrollment outside the approved batch remain future work. The controls are not published to production Stats.

Use one control bar at the top of the stats page. An **Image Manager** button opens a popup containing gallery selection, freshness actions, conversion allowance, batch approval, pending work, progress, and failures. A badge indicates when the three-month review is due or work needs attention.

### Freshness review and selective scans

- Replace the proposed 15-minute metadata polling with manual scans. The three-month reminder does not automatically scan any galleries.
- Calculate the reminder when the stats interface loads, using the last completed review date. A reminder requires no recurring background scan.
- Provide a gallery dropdown so Wayne can scan the galleries he has edited. Any all-galleries scan must be an explicit selection, never the default consequence of acknowledging the reminder.
- Provide **Freshness review completed** separately from the scan action. Wayne can confirm that he reviewed what needed attention without scanning every gallery. Confirmation resets the three-month reminder.
- Record the last completed review separately from each gallery's last successful scan. A confirmation is not evidence of a scan; failed scans remain visible and do not advance the successful-scan date.
- Scans compare source freshness with the generation already prepared in R2, rebuilding only changed, enrolled images. A scan alone must not enroll untouched images. Explicitly approved gallery conversion batches are a separate enrollment action.
- Named galleries are the scope of this registry. Expeditions retain their current API-driven delivery; their freshness behavior requires separate treatment. Owner OAuth and one real replacement test were completed on November 29. For `i-rTwWXgw`, `ArchivedMD5`, `Serial`, and `LastUpdated` changed; `Date` and `DateTimeUploaded` did not. Compare the checksum against the active R2 generation, retain the revision, and refresh the API-provided source URLs for new generations. Do not use upload date as the rebuild trigger. [Replacement evidence](image-replacement-test-evidence-2026-11-29.json).

### Free-only conversion budget and pending work

- Keep conversions within the available free allowance. A batch approval authorizes use of free capacity and never authorizes paid overages.
- Show the current cycle, estimated account-wide conversions remaining, when that estimate was updated, the selected gallery's required conversions, and the projected balance after approval. Distinguish committed/reserved capacity from capacity still available, and retain a safety reserve for other account activity.
- Count only missing or outdated variants, deduplicated by image, source revision, size, and conversion profile. Current WebPs require no new conversion. The approved profile remains S quality 60 and M quality 50.
- Offer **Approve gallery batch** and **Queue for next cycle**. For illustration only, 3,200 remaining minus 1,578 required leaves 1,622; the actual estimate comes from the selected gallery and current usage, not these sample numbers.
- Save approved pending work durably in the database when capacity is exhausted. Do not rely on a long-lived transport-queue message to survive until the next month.
- A small monthly resume job can restart previously approved pending work after the provider's allowance resets. It does not scan the site or expand enrollment. Recheck the current source revision before converting delayed work and reserve capacity before dispatch so concurrent jobs cannot spend the same remaining allowance.
- Serve a current JPEG wherever a current WebP is not ready. On a detected source replacement, stop selecting the outdated WebP while its replacement waits for capacity. The existing replacement-aware cache requirements still apply to JPEG fallback.
- Cloudflare's published transformation allowance is 5,000 unique transformations per calendar month. Save successful output in R2 so normal viewing does not re-run transformations. Confirm the production conversion mechanism and account-wide usage reporting before treating the dashboard estimate as a hard budget guarantee. Worker, database, and R2 usage are separate allowances. See [Cloudflare Images pricing](https://developers.cloudflare.com/images/pricing/).

## Browser compatibility results

Live pages were opened in Chromium with desktop and mobile-emulated viewports. Image requests were intercepted only inside the test browser: existing `/img/...jpg` requests received a simulated `302` to an existing first-party WebP sample. This did not change the public website or its Worker. Analytics submissions were suppressed.

| Surface | Desktop | Mobile emulation | What was exercised |
| --- | --- | --- | --- |
| Homepage | Passed image decoding | Passed image decoding | Carousel, visible thumbnails, shared image widgets |
| Gallery home | Passed image decoding | Passed image decoding | Hero and preview strip, including scrolling to previews |
| `/all` collection page | Passed image decoding | Passed image decoding | Hero, responsive `srcset`, lazy artwork grid; mobile grid scrolled into view explicitly |
| Chapter viewer | Passed image decoding and next-chapter navigation | Passed image decoding and next-chapter navigation | Existing semantic JPEG addresses and chapter image load behavior |
| Chapter grid mode | Passed image decoding | Passed image decoding | Actual `RebuiltScrollGrid`, using medium semantic URLs |
| Zoom | Passed image decoding | Not exercised | Desktop chapter zoom, L and XL image elements |

The representative collection was `/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Color`; the initial chapter was `i-ncFcHDM`. Ten desktop/mobile cases and one focused mobile `/all` follow-up returned HTTP 200 pages with no broken visible proxy images in the inspected states. Final redirected responses had `Content-Type: image/webp`. The browser's image `src` and `currentSrc` continued to expose the declared JPEG URL, while the network fetched WebP successfully.

The sample was deliberately the same WebP for every intercepted image. This checks whether existing rendering and navigation accept the response; it does not validate the appearance, aspect ratio, compression, or color of the eventual converted artwork. Safari, physical mobile devices, actual R2 delivery, replacement detection, and production cache behavior were not tested.

The homepage, gallery home, and grid emitted React hydration error 418. Six matching normal-delivery baseline checks emitted the same error without simulated redirects. The warning is therefore present in the baseline and is not evidence that a WebP redirect caused it. `/all` and chapter checks did not emit that error. No unrelated hydration fix was made.

Full observations and source inventory: [compatibility evidence](image-delivery-component-compatibility-evidence-2026-11-29.json).

## Shared website entry points

| Area | Current entry point | Integration consequence |
| --- | --- | --- |
| Semantic image names and responsive sources | [imageProxy.js](../src/utils/imageProxy.js) | Central place to preserve the existing calling interface while changing delivery URLs |
| Lightweight client and commerce images | [imageProxyCore.js](../src/utils/imageProxyCore.js) | Must follow the same delivery contract and preserve the requested size |
| Active chapter grid | [RebuiltScrollGrid.jsx](../src/components/RebuiltScrollGrid.jsx) | Already uses the semantic helper at `m`; no per-gallery grid rewrite |
| Separate gallery lightbox grid | [GalleryLightbox.jsx](../src/components/GalleryLightbox.jsx) | Own local `/img/${id}/s.jpg` builder; needs the shared builder for the initial browser-cache transition |
| Chapter viewer | [ChapterGalleryBase.jsx](../src/components/ChapterGalleryBase.jsx) | Main image uses the semantic helper; fallback and slideshow handoff also use a local legacy builder |
| Direct chapter hydration | [ChapterGalleryDirect.jsx](../src/components/ChapterGalleryDirect.jsx), [buildDirectImagePayload.js](../src/utils/buildDirectImagePayload.js) | Passes ImageKeys through the common viewer; payload source is constructed through the helper |
| Gallery home hero | [GalleryInfo.jsx](../src/components/GalleryInfo.jsx) | Uses the semantic helper; existing load/error handlers accept decoded image responses |
| Preview grids in page footer | [GalleryPreviewStrip.astro](../src/components/GalleryPreviewStrip.astro), [Footer.astro](../src/components/Footer.astro) | Visible images use the helper; preview preloads construct legacy URLs independently |
| Homepage | [index.astro](../src/pages/index.astro), [HomeCarousel.jsx](../src/components/HomeCarousel.jsx), [TombstoneNav.jsx](../src/components/TombstoneNav.jsx) | Primary artwork delivery uses semantic helpers; local backgrounds/logos are separate static assets |
| Sidebars and mobile stories | [LandingRightImages.jsx](../src/components/LandingRightImages.jsx), [MobileStoryImages.jsx](../src/components/MobileStoryImages.jsx) | Shared helper integration covers their artwork references |
| Responsive ImageBar | [ImageBar2.jsx](../src/components/ImageBar2.jsx) | Both `src` and every `srcset` candidate come from shared helpers |
| Standard `/all` renderer | [generic all route](../src/pages/[...gallery]/all.astro) | Uses semantic `s`/`m` URLs and has a separate preload routine |
| Current collection `/all` renderer | [CommercialCollectionAllPage.astro](../src/components/all-pages/CommercialCollectionAllPage.astro) | Own wrappers delegate to semantic helper; page wrappers need no individual rendering rewrite |
| Commercial doorway grids | [CommercialDoorwayAllPage.astro](../src/components/doorway/CommercialDoorwayAllPage.astro), [CollectionDock.astro](../src/components/doorway/CollectionDock.astro) | Thumbnail and hero normalization already delegate to shared helpers |
| Zoom | [ZoomOverlay.jsx](../src/components/ZoomOverlay.jsx) | Own L/XL URL builder and preload; route all three uses through shared delivery logic |
| Slideshow | [Gallery-Slideshow.jsx](../src/components/Gallery-Slideshow.jsx), [Gallery-Slideshow-Story.jsx](../src/components/Gallery-Slideshow-Story.jsx) | Preserve image URLs supplied by the chapter viewer or shared helper; preloads remain non-enrolling |

The source inventory found 153 files outside `src/data` importing one of the two image URL helpers, 57 `[id].astro` route files, 30 `all.astro` route files, and 60 `GalleryShell*.astro` files. These are source counts, not claims that every route has been browser-tested. Shared templates explain why many pages can inherit a small number of changes.

## Exceptions and the actual change boundary

A textual scan found 20 source files constructing interpolated `/img/` URLs themselves. That count includes the two shared helpers, a preload utility, admin code, archived/demo files, and older component variants; it is not a list of 20 mandatory active-site changes. The evidence file preserves the complete list and line numbers.

Active places to account for include the local builders in `ChapterGalleryBase`, `GalleryLightbox`, `ZoomOverlay`, `warmImage`, `GalleryPreviewStrip`, `FeaturedCollection`, `ArtworkSearch`, and `EngrainedOrderModal`, plus image schema paths in `GalleryShellCore` and `getStructuredData`. Consolidating these into the shared delivery contract avoids subsequent widget-by-widget versioning changes.

The scan also found literal ImageKey proxy URLs in 17 source files. Many are data inputs to `CommercialDoorwayAllPage`, which normalizes them through `forceImageSize` and the semantic helper before rendering. Those inputs do not automatically require individual edits.

Two checked exceptions render literal URLs directly: [OBV-Wild-West.astro](../src/pages/OBV-Wild-West.astro) and the artwork supplied by [Getting-Past.astro](../src/pages/Other/Getting-Past.astro) to [EssayArtworkPlaceholder.astro](../src/components/EssayArtworkPlaceholder.astro). Legacy proxy support will keep these URLs working, but introducing a new browser-cache namespace requires normalizing such outputs or updating the few literal callers. A helper-only edit would not change a direct literal URL already cached for one year.

The [image sitemap generator](../scripts/generate-image-sitemaps.mjs) and [merchant generator](../scripts/generate-merchant-products.mjs) construct image URLs independently. They must be reviewed alongside [BaseLayout](../src/layouts/BaseLayout.astro) and structured data. Display URLs, indexed image URLs, and Merchant image URLs must be consistent with their intended format and update policy.

Existing image regexes and size handling also explain why the public route contract should be preserved. The current helpers recognize `s`, `m`, `l`, `xl`, and `src`; future `x2` needs an intentional addition. Rewriting stored gallery records to public R2 object paths is unnecessary and would increase scope. Existing source data can remain as fallback information.

Expeditions and excluded archive paths retain their existing delivery behavior. The Worker must enforce the named-gallery allowlist; the mere existence of an ImageKey or `/img/` request does not enroll it.

## Enrollment remains a separate client action

Chapter rendering already distinguishes chapter mode from grid mode and preview selection. `ChapterGalleryBase` has `chapter_view` logic and a `qualified_chapter_view` check requiring a loaded image, visible document, and one-second delay. This provides a shared place to integrate actual-view enrollment. The final enrollment gate must also respect the displayed chapter, named-gallery scope, and agreed slideshow exclusion.

Enrollment must not be inferred from `L` downloads, generic `onload`, redirects, thumbnails, or preloads. Gallery home heroes also request L without being chapter views. Do not make acquisition dependent on analytics suppression or session analytics deduplication; a dedicated enrollment action can reuse the viewer state without treating analytics storage as the migration control.

## Google and Merchant implications

Google's general crawler follows redirects, but that does not establish compatibility with every Google product. Merchant Center explicitly asks for direct image links without redirects. For K4, a blanket redirect on the existing image URLs is therefore not the recommended final architecture. [Google crawler HTTP behavior](https://developers.google.com/crawling/docs/troubleshooting/http-status-codes), [Merchant broken-image guidance](https://support.google.com/merchants/answer/12159031?hl=en), [Merchant image-processing guidance](https://support.google.com/merchants/answer/12157889?hl=en).

Wayne clarified the delivery contract on November 29: existing JPEG URLs remain usable and return JPEG directly through the SmugMug proxy. Site display uses explicit WebP URLs served directly from R2 through the Worker. Select format by the requested URL, without user-agent-specific content or a JPEG-to-WebP redirect. Preserving the legacy JPEG route does not require storing JPEG display copies in R2. Downloaded JPEG conversion inputs can remain temporary and be deleted after successful WebP preparation.

Both formats must reflect the current source picture. When a SmugMug replacement is detected, regenerate the enrolled image's WebP set and make the JPEG proxy use the corresponding current source bytes. The JPEG path therefore needs the replacement-aware edge-cache behavior as well; leaving its existing one-year cache untouched would preserve a stale picture. Image format conversion alone is not a reason to change Merchant feed URLs. Google can also discover the on-site WebP URLs; this contract distinguishes requested representations, not human visitors from Google.

Internal R2 revision keys can still prevent stale edge-cache reuse: choose the active generation before looking up its bytes, and include revision, size, and format in that cache key. Stable outward URLs need a short or revalidating browser policy; they cannot receive a one-year immutable lifetime while their bytes are expected to change. Existing year-long browser copies still require the initial shared URL transition, including the exceptional raw builders.

Google keeps its own image copies independently of our edge and browser caches. Merchant guidance recommends updating the submitted direct image URL when the product image is replaced, to prompt recrawling. Any revision URL belongs directly in the feed when needed, without an intermediate redirect; avoid changing feed URLs merely because a background encoding or monthly job ran. Our own cache refresh cannot force Google's stored preview to refresh immediately. [Merchant image-processing guidance](https://support.google.com/merchants/answer/12157889?hl=en).

Before rollout, validate actual format and `Content-Type`, direct HTTP 200/HEAD responses, JPEG fallback, WebP readiness, responsive images, image sitemaps, Product schema, Merchant feed URLs, bot access, and browser/edge freshness using the final implementation. The successful redirect simulation is evidence of component flexibility, not approval of the redirect architecture or a completed migration.
