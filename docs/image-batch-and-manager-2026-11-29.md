# Wild West batch and Image Manager staging

This is the batch-stage snapshot. For the subsequent homepage sizing correction and refreshed current-code R2 preview, see [Homepage medium previews, November 30](image-home-medium-previews-2026-11-30.md). Production R2 activation remains pending.

The approved batch is complete. All 789 unique images in the six Wild West and Western Cowboy Portrait galleries have five verified display files in private R2: 3,945 files total. S is WebP quality 60; M is WebP quality 50. L, XL, and X2 retain the downloaded JPEG bytes. No original masters were downloaded. The 1,578 conversions used local Sharp and consumed zero Cloudflare Images transformations.

| Slot | Files | Stored bytes |
| --- | ---: | ---: |
| S WebP | 789 | 7,909,402 |
| M WebP | 789 | 19,026,894 |
| L JPEG | 789 | 110,582,534 |
| XL JPEG | 789 | 143,769,769 |
| X2 JPEG | 789 | 297,998,236 |

Display objects total 579,286,835 bytes, excluding registry metadata and older pilot objects. Each upload was read back and hash-checked before that image became ready. There are zero failed, running, or queued batch images. Conversion inputs and resumable output files remain in the ignored local work directory; R2 stores S/M WebPs and the three larger JPEG variants. The bucket's public endpoint is disabled and it has no custom domains. X2 remains privately collected; the production public-X2 flag is disabled.

## Controls and delivery implementation

The Stats control bar now has an Image Manager popup in source. The running local preview is [http://127.0.0.1:4340/](http://127.0.0.1:4340/). It shows the six approved galleries, progress, failures, estimated missing conversions, separate gallery scan and batch approval actions, and a separate freshness-review confirmation. Confirming a review resets the three-calendar-month reminder without scanning galleries or changing their scan dates.

The shared website helpers select explicit WebP URLs for ready S/M variants. Larger sizes remain JPEG. Existing JPEG endpoints continue to return JPEG without a format redirect. A global image error handler recovers responsive WebP failures to JPEG, including when React reuses the same image element between chapters. The initial `__k4delivery` namespace avoids reusing the site's former long-lived browser copies on updated onsite URLs.

The staged Worker resolves the registry's current source before looking up cached bytes. A checksum or known serial mismatch prevents serving the old generation. Internal cache keys include source revision and asset SHA-256. Outgoing mutable image responses require browser revalidation; ETags support unchanged responses. Scans invalidate a changed generation and rebuild its display files, with JPEG fallback while WebP is unavailable. A SmugMug replacement becomes known when Wayne runs the selected gallery scan; there is no automatic 15-minute source polling.

The local publisher has a durable SQLite registry, prepared-file reuse, a single-publisher lock, and upload verification. Stats jobs can be stored privately in R2; the optional local `--cloud-runner` bridge processes them while the computer is awake. The default preview does not repeatedly poll Cloudflare. This is a local encoder deployment, not an always-running hosted conversion service.

## Verification

- 38 targeted tests passed, covering registry/revision selection, stale cache rejection, serial-only replacements, JPEG fallback, private transfer authentication and paths, conditional job claims, review/scan separation, free-budget bookkeeping, and existing order tracker routes.
- The authenticated staging Worker returned the expected JPEG/WebP types on nine real image paths. Eight R2 paths passed conditional GET (304) and HEAD checks. Unauthenticated staging requests returned 401. Staging version: `f22096e7-7624-4dfe-b8f5-714e2af9a353`.
- Desktop and mobile popup checks passed. Responsive JPEG recovery passed across repeated URL changes on the same image element.
- Six representative page cases exercised homepage, gallery home, desktop/mobile `/all`, and desktop/mobile chapter views, including the desktop chapter grid. No inspected image decode errors occurred. Gallery home emitted an existing text-content hydration mismatch; it is recorded in the evidence rather than counted as a clean page-error run. Earlier unchanged-site checks also observed hydration warnings.
- These page checks used a temporary local Astro configuration bypassing unrelated SEO middleware and the Netlify adapter. They verify image delivery in representative components, not a complete production build or every route.
- A real selective scan of Native Americans Black & White checked eight images with zero changes and zero failures. Its successful scan date advanced; the global review confirmation did not change.
- Both production Worker configurations compiled with Wrangler `deploy --dry-run`. Neither was published.

## Rollout boundaries

Production image serving and Stats are unchanged. The production R2 and X2 flags are false, and the exported 789-image readiness file remains disabled. Only the separate bearer-protected staging Worker was deployed. No Netlify deployment occurred.

Actual-view acquisition for additional, unported named galleries is still a separate implementation step. Ordinary image requests, preloads, warmers, grids, and slideshows do not acquire anything in this staged read-only delivery path. Expeditions and `/Other` are outside this batch and retain their existing behavior.

Cloudflare Images account headroom remains unverified; the UI does not invent a remaining balance. Hosted Cloudflare conversion and a monthly allowance-reset resume service are disabled/unimplemented. The local encoder has no per-image encoding charge; Worker/R2 operations and storage still have their own usage. Multi-publisher crash recovery and automatic recovery of a claimed cloud job after a runner dies need further work before an unattended hosted service is claimed.

Publishing Stats requires separate authorization for the analytics Worker under the repository's Wrangler deployment instructions. Image-proxy activation and website publication are separate rollout operations. Review and activate those deliberately after the local preview; do not treat the completed batch as production activation.

Evidence: [batch](image-batch-completion-evidence-2026-11-29.json), [stage](image-delivery-stage-evidence-2026-11-29.json), [popup and fallback](image-manager-browser-evidence-2026-11-29.json), [representative pages](image-delivery-page-evidence-2026-11-29.json), [real scan](image-manager-scan-evidence-2026-11-29.json).
