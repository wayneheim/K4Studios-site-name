# One-image R2 pilot

Completed November 29, 2026, using `i-rTwWXgw` and the already captured before/after Lightroom replacement. This is a private replay of those two revisions, not a live-site rollout. The pilot left the replacement's current revision active at completion.

The pilot successfully stored and served the display files from real R2, warmed the older revision in the real Worker Cache API, and switched to the updated revision without deleting those old cache entries. During the rebuild-waiting state it selected current SmugMug JPEG fallback instead of selecting the old WebP. No production image routes, website helpers, or analytics Worker were changed.

## Files and resources

- Private R2 bucket: `k4-image-pilot`. Its managed public endpoint is disabled and it has zero custom domains. It contains two five-file generations, totaling 998,003 image bytes, plus the small registry JSON. No S/M JPEG conversion inputs or full-resolution masters were uploaded to it.
- Separate read-only Worker: `k4-image-pilot.wayneheim.workers.dev`, requiring a server-held bearer token. It serves only `i-rTwWXgw`; anonymous requests return 401 and other ImageKeys return 404. No website-domain routes are configured.
- Current deployed version: `719f8381-452e-4c95-a7ed-b301dae2bc90`, 100% traffic. This is the pilot Worker, not the existing image proxy or analytics Worker.
- [Worker and delivery contract](../cloudflare-worker/image-pilot/worker.js), [explicit pilot Wrangler config](../cloudflare-worker/wrangler.image-pilot.toml), [replay runner](../scripts/image-r2-pilot.mjs), [generation preparation and promotion](../scripts/lib/image-pilot-generation.mjs), and [local durable budget ledger](../scripts/lib/image-pilot-budget.mjs).
- [Live verification evidence](image-r2-pilot-evidence-2026-11-29.json) records the checks, exact object hashes, sizes, revision metadata, and deployed version. It contains no tokens or source authentication credentials.

## Preserve the website's existing size map

The site's `m` slot for this photo uses SmugMug L, rather than SmugMug M. The pilot preserves that choice. A future generalized implementation must derive each photo's mapping from the current gallery manifest, rather than apply this one photo's map to every image.

| Site slot | SmugMug source | Pixels | Stored format |
| --- | --- | --- | --- |
| s | S | 225 x 300 | WebP, quality 60 |
| m | L | 450 x 600 | WebP, quality 50 |
| l | XL | 576 x 768 | Original display JPEG bytes |
| xl | XL | 576 x 768 | Original display JPEG bytes |
| x2 | X2 | 720 x 960 | Original display JPEG bytes |

For the replacement revision, S fell from 21,544 to 4,222 bytes (80.4% smaller), and the site's M fell from 69,262 to 12,698 bytes (81.7% smaller). These figures are for this photograph, not a collection-wide savings guarantee. No resizing was performed. Larger files are byte-for-byte identical to the downloaded display derivatives.

## Cache and promotion checks

The authoritative registry is a single private R2 object. Each image request reads it before deciding which immutable generation to look up in the byte cache. Generation object keys include the original checksum, conversion profile, site size, and file extension.

1. A cold registry selected JPEG addresses. Actual fallback returned the current JPEG directly; an unavailable `.webp` address returned an uncached 404, never JPEG bytes under a WebP name.
2. Both saved generations were prepared and read back from R2, verifying all five hashes and output dimensions before activation.
3. All five old generation files were deliberately warmed in the real Worker Cache API. Hits were observed at CMH. This verifies one edge location; it is not a test at every location.
4. Advancing the registry's known source checksum disabled the old WebP even though its bytes remained cached. JPEG fallback returned the current source picture.
5. A generation with a checksum different from the registry's current source checksum was rejected for promotion. Local tests also rejected incomplete uploads.
6. Switching the active registry record selected the updated R2 files at all five sizes. Old ETags received HTTP 200 with updated bytes; matching current ETags received 304. HEAD requests succeeded without a body.
7. Existing-style JPEG requests continued returning a direct HTTP 200 JPEG after WebP activation. A local failure test also verified that missing larger R2 JPEGs fall back to SmugMug; missing WebPs return an uncached error for caller-side JPEG fallback.

Pilot image responses use `private, max-age=0, must-revalidate`. Internal byte-cache copies have long lifetimes because their keys identify a specific generation. Production public-response policy and the transition from the old one-year browser cache still require website/proxy integration; this pilot does not change old browser copies.

## Free conversion and durable work

Conversion used the installed local `sharp` encoder, WebP effort 4, matching the engine used for Wayne's approved comparison. It made **zero Cloudflare Images transformation calls**. The pilot cannot establish Cloudflare encoder equivalence or the account's available transformation balance.

Images usage/billing access returned 403 with the saved Wrangler OAuth scopes. No Images binding is configured, and no Images plan was upgraded. Automatic Cloudflare conversion remains disabled until account-wide allowance reporting and the free-only gate can be verified. The published 5,000 allowance must not be displayed as an observed remaining balance.

The pilot's SQLite ledger has an explicit four-conversion test allowance: two per saved revision. It is labeled `local-sharp-pilot`, not Cloudflare account usage. Reservations are atomic; unchanged completed jobs are reused without conversion. Pending jobs survive closing/reopening the database, and tests verified that they can reserve capacity in a new cycle. Failed jobs conservatively consume their reservation and require review; interrupted running jobs are not automatically retried. No monthly scheduler was installed in this pilot.

Local tests: `node --test cloudflare-worker/test/image-pilot.test.mjs` — nine passed. Wrangler's build-only check passed with the explicit pilot config. The live replay passed all eight recorded checks. Rerunning `node scripts/image-r2-pilot.mjs` republishes only the isolated pilot and temporarily replays its historic state; completed generation files are reused without new conversions. It requires the saved owner authorization, the captured fixtures, and the existing Wrangler OAuth login. A local publisher lock prevents overlapping replays.

## Production work that remains

The pilot has one publisher, an R2 registry record, and a local durable conversion ledger. Production needs the shared registry/job service with conditional promotion across publishers; actual-view enrollment and warmer/preload exclusions; verified provider-wide free-budget accounting; and a hosted conversion path that does not depend on Wayne's computer. These are not supplied by the private replay runner.

Website integration must implement the approved shared readiness selection and JPEG error fallback across the audited helpers and exceptions, including semantic names, responsive sources, `src` aliases, and the initial browser-cache URL transition. The pilot intentionally supports only its five simple size addresses.

The approved stats-bar Image Manager popup, selective scans, independent three-month review confirmation, gallery batch estimates, approvals, and monthly resumption of approved queued work remain the next implementation stage. No collection batch has run.
