# Current image serving and cache refresh

For Wayne, Hank, Scout, and Quill — November 29, 2026.

**Editing an image on SmugMug does not automatically refresh its cached K4 image.** Once the K4 URL is cached, the proxy can serve it without contacting SmugMug or checking image metadata. Both the proxy image cache and the browser response use a one-year lifetime. The existing gallery refresh tools submit URLs that differ from the Worker's current cache keys.

There is a second dependency: on a miss, the proxy reads a stored SmugMug derivative URL. If replacement changes that URL, the stored mapping must also change. Purging an image does not discover its new source URL.

The live image Worker was checked through the saved Wrangler OAuth login. Its active version is `eb9e5078-444c-4a4b-bea3-b71235975a1a`, serving 100% of traffic, deployed November 17, 2026 at 22:41:52 UTC. The downloaded production module confirms the serving and caching logic described below. Selected account and API observations are saved in [the accompanying evidence](image-serving-audit-evidence-2026-11-29.json). No serving code, Cloudflare configuration, image, or gallery was changed; no deployment or purge ran.

## C Republish and purge

### 6 What happens after a SmugMug replacement

For the ten-minute example:

1. A visitor requests a K4 image URL. A successful response gets cached at that visitor's Cloudflare location and may also be cached by their browser.
2. Wayne replaces the photo on SmugMug under the same ImageKey.
3. The browser can reuse its existing image without making a network request. Otherwise, the Worker checks its cached image first.
4. On an image cache hit, the Worker returns the old bytes. It does not check SmugMug, `LastUpdated`, `ArchivedMD5`, a webhook, or the manifest.
5. On a miss or expiration, the Worker uses the derivative URLs currently in its manifest. Its origin fetch also requests a one-year Cloudflare cache lifetime. A miss in the first cache therefore does not guarantee a fresh request reaches SmugMug.

**There is no automatic replacement-to-invalidation mechanism in this path.** Cache entries can be evicted before their TTL, but eviction is not a dependable freshness mechanism. If the stored derivative URL becomes obsolete, expiration alone also does not repair the mapping.

The source mapping for the permanent collection is in gallery `.mjs` files and the generated `public/image-manifest.json`. The image Worker does not read a D1 image URL registry on a miss. [Manifest generator](../scripts/generate-image-manifest.cjs), [Worker cache lookup and miss handling](../cloudflare-worker/k4-image-proxy.js).

There are manual and deployment-related purge tools:

| Mechanism | Current behavior | Limit |
| --- | --- | --- |
| Gallery Editor Pro, Refresh Image Cache | Calls the Netlify `purgeGalleryCache` function; submits four size URLs per image, then warms the first 12 images at `s` and `l` | Wrong host for normal `www` requests; lacks `.jpg` and the internal cache version; omits `src` and origin-fetch URLs |
| `npm run purge-gallery -- <gallery-path>` | Submits four size URLs per image; optional `--warm` | Uses `www`, but still lacks `.jpg`, internal version, `src`, and origin-fetch URLs |
| `scripts/purge-cloudflare.js` | Requests `purge_everything` if its two environment variables exist | Runs at the end of Netlify's **build command**, before publication; it is not a SmugMug replacement hook |
| `scripts/purge-cloudflare.cjs` | Standalone manual full-zone or configured file purge | Depends on the submitted purge scope and valid credentials |

For example, the CLI submits `https://www.k4studios.com/img/i-ncFcHDM/l`, while the Worker stores the normal request under `https://www.k4studios.com/img/i-ncFcHDM/l.jpg?__k4v=20260624-merchant-jpeg`. The editor function submits the bare-domain version instead. An accepted purge request for those older URLs does not establish that the current image entries were cleared. Neither tool refreshes the SmugMug source mapping.

The build purge logs failures without reliably failing the build; missing credentials also let the build continue. A successful site build is not proof that a purge happened. [Editor function](../netlify/functions/purgeGalleryCache.cjs), [gallery CLI](../scripts/purge-gallery.mjs), [build purge](../scripts/purge-cloudflare.js), [Netlify configuration](../netlify.toml).

### 7 Global versus local purge

The tools call Cloudflare's zone purge API, which is a global invalidation mechanism. They do not call `caches.default.delete()`. A Worker cache deletion would clear only the executing location. Cloudflare documents full-zone purge for Cache API entries and cautions about URL purges with Worker-defined custom keys. The current rewritten keys need a proven purge strategy; appending the missing suffix alone is not a demonstrated fix. [Cloudflare cache and purge behavior](https://developers.cloudflare.com/workers/reference/how-the-cache-works/).

The Worker sets no per-image `Cache-Tag` or fetch `cacheTags`. There is currently no implemented global “purge this ImageKey across every size” operation. The gallery tools attempt enumeration, with the omissions above. Clearing the K4 Cache API entries must also account for the separate origin-fetch cache, whose URL is the SmugMug derivative URL.

The existing [purge documentation](cloudflare-purge.md) describes an after-publication Netlify plugin. That plugin is absent from this checkout and is not registered in the current `netlify.toml`; the active configuration invokes the build-time script instead.

### 8 Browser copies after edge purge

Successful proxy responses send:

```http
Cache-Control: public, max-age=31536000, immutable
```

A visitor's browser can retain the same URL for up to one year without checking the edge. An edge purge cannot remotely clear that browser entry. Browser eviction or a forced reload may cause another request, but neither supplies a reliable site-wide update mechanism.

Changing the Worker's internal `IMAGE_CACHE_KEY_VERSION` changes its edge lookup, **not the URL already stored by browsers**. A future replacement mechanism must coordinate the source mapping, edge invalidation, and browser-visible freshness. A browser-visible revision URL is one possible design; shorter browser caching with revalidation is another. Neither is implemented here.

## A The image Worker request path

### 1 The complete normal path

The live routes attach `k4-image-proxy` to `k4studios.com/img/*` and `www.k4studios.com/img/*`. This is distinct from Netlify page rendering and the analytics Worker. Other routes present in the source do not establish that those routes invoke this Worker in production.

1. The ingress check can reject the confirmed rotating crawler with `403`, `no-store`.
2. Parse the image route. Accepted slots are `s`, `m`, `l`, `xl`, and `src`, with optional JPEG extensions on the legacy form. Semantic filenames resolve to `l`; `/s/<filename>.jpg` and `/m/<filename>.jpg` resolve to those explicit slots. Invalid routes return `400`, `no-store`.
3. Old `OG-`, `TW-`, `PN-`, and `SD-` attribution prefixes receive a `301` to the unprefixed size URL, cached for one day. `i-k4studios` returns a transparent placeholder GIF.
4. Check emergency IP blocks and applicable bot controls. These can return `403` or `429`, or add a delay, before the image cache lookup. Protection failures generally fail open.
5. Build the canonical cache request: replace the pathname with `/img/<ImageKey>/<slot>.jpg`; retain the hostname and other query parameters; set `__k4v=20260624-merchant-jpeg`; use GET.
6. Look in `caches.default`. On a hit, apply the required image-policy headers, perform eligible analytics logging, and return the bytes. HEAD gets the same headers with no body.
7. On a miss, load the manifest: fresh isolate memory first, then `caches.default` under the manifest URL, then a network fetch. Memory and the explicit manifest cache have a 3,600-second lifetime. Existing stale memory is retained as a fallback if fetching or parsing fails.
8. Resolve ordered, deduplicated origin candidates from that ImageKey's manifest fields. Missing ID or candidates returns `404`, `no-store`.
9. Fetch the selected SmugMug URL as GET, with fixed image Accept and Worker User-Agent headers, plus Referer when present. Fetch can itself use Cloudflare caching. No image transformation occurs here.
10. Return the first successful candidate. Non-success responses below 500 try the next candidate; 500 and above stop fallback. A thrown fetch error tries the next candidate. If every attempt fails, return the last unsuccessful response, or `404` if none exists. An outer handler failure returns `500`. These error responses use `no-store` at the Worker response layer.
11. Store successful bytes asynchronously with `ctx.waitUntil(caches.default.put(...))` and return them. This is cache warming on demand, not permanent image acquisition or R2 storage.

Only 200 responses enter the explicit image cache. The origin-fetch settings do not specify a status-specific TTL, so the error policy at that underlying cache is not established by the `no-store` header on the newly constructed outward response. [Worker](../cloudflare-worker/k4-image-proxy.js), especially `fetchJSONWithCache`, `parseImageRoute`, `proxyImageWithFallback`, and `handleImageRequest`.

### 2 Cache layers and keys

| Layer | Lookup/key | Lifetime or control |
| --- | --- | --- |
| Browser image cache | Public image URL | One-year immutable response |
| Worker image Cache API | Canonical GET URL, hostname, retained query, internal version | One year on successful stored responses; location-local storage |
| Worker origin fetch | Actual SmugMug derivative URL; no explicit `cf.cacheKey` | `cacheEverything: true`, `cacheTtl: 31536000` |
| Manifest memory | Worker isolate's parsed manifest | 3,600 seconds; stale fallback on failure |
| Manifest Cache API | `https://www.k4studios.com/image-manifest.json?v=20260924-getting-past` | 3,600 seconds |

The image response has no generated `Vary` header or explicit User-Agent/Accept cache partition. Semantic filenames and legacy filenames for the same slot share the canonical Worker entry, but the browser still sees different public URLs. Bare-domain and `www` keys differ. Arbitrary retained query parameters can create additional entries.

Live sample requests returned JPEG even when the requester advertised WebP. The Worker intentionally uses a fixed upstream Accept header to avoid format variation behind `.jpg` URLs; it does not currently generate WebP.

Cache Rules and Page Rules could not be read with the available OAuth scopes: those API reads returned 403. Their configuration is therefore unverified. The live manifest response itself had `Cache-Control: public, max-age=86400, must-revalidate`, so an hourly Worker manifest refresh does not guarantee fresh underlying manifest content.

### 3 The miss URL and size fallback

The Worker does **not** construct a current derivative from ImageKey alone. It selects a full URL or origin-relative path from the manifest, prepending `https://photos.smugmug.com` to an origin-relative path.

Observed example for `i-ncFcHDM`, slot `m`:

```text
https://photos.smugmug.com/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Color/i-ncFcHDM/2/M7QxZ3VQRcVfqZKGVxdT9vfz9wHZFG8qvVtnR6c5v/L/cowboy%20photography%20painting_HF29245-250-L.jpg
```

That stored URL includes SmugMug's version and derivative identifier. The proxy hides the SmugMug hostname and original filename from the public asset URL; it **retains the ImageKey** in the K4 path. The semantic filename is a public route name, not a rewritten file stored on SmugMug.

| Requested slot | Candidate manifest fields, in order |
| --- | --- |
| `s` | `s`, `m`, `src` |
| `m` | `m`, `s`, `l`, `src` |
| `l` | `l`, `m`, `s`, `xl`, `src` |
| `xl` | `xl`, `l`, `m`, `s`, `src` |
| `src` | `src`, `s`, `m`, `l`, `xl` |

Fallback follows the actual URLs in those fields. The `s` chain avoids the `xl` field explicitly, but its `src` fallback can still contain XL bytes.

### 4 Direct SmugMug delivery

Yes. Expedition index cards, gallery grid images, previews, and slideshow/preload images receive direct `photos.smugmug.com` URLs from the API. Expedition order previews and cart thumbnails preserve those URLs too. The live Expedition index contained three direct image sources; the sampled Echoes page contained 24 direct grid sources and 24 direct large-preview attributes.

Permanent collection grid/viewer paths use the proxy helpers. Main layout OG, Twitter, and associated image schema URLs normalize recognized ImageKeys through the proxy, generally at `l`; image sitemaps and merchant generation also construct semantic K4 image URLs. Local `/images/...` illustrations are served as static site assets. Their dimensions are not defined by the proxy slots.

An internal Engrained status panel also renders `masterImage.srcS` directly. An unused StoryBaker slideshow component selects raw source fields, but its only located import is commented out; it is not evidence of active visitor delivery. The checked order/share notification email templates do not embed image thumbnails; historical email bodies and third-party preview caches were not inspected.

Sources: [Expedition renderer](../src/components/ExpeditionGalleryPage.astro), [API adapter](../src/lib/smugmug.ts), [cart](../src/components/commerce/NativeCartPage.jsx), [layout](../src/layouts/BaseLayout.astro), [image sitemaps](../scripts/generate-image-sitemaps.mjs), [internal panel](../src/components/EngrainedStatusPanel.jsx).

## B Requested sizes and real dimensions

### 5 The current map

**The slots are not fixed pixel dimensions.** The live manifest has 3,230 ImageKeys. Its direct field mappings are:

| K4 field | SmugMug derivatives present | Field absent |
| --- | --- | --- |
| `s` | S: 3,088; M: 7; L: 1 | 134 |
| `m` | M: 1,772; L: 1,309; XL: 10 | 139 |
| `l` | L: 1,782; XL: 1,313; M: 1 | 134 |
| `xl` | XL: 3,021; L: 75 | 134 |
| `src` | XL: 3,157; L: 73 | 0 |

Missing fields use the fallback chains above. The generator merges duplicate ImageKeys by derivative quality; it does not enforce one uniform source size per slot.

Actual API-reported dimensions, **width × height**, for two checked images:

| SmugMug derivative | Portrait `i-ncFcHDM` | Landscape `i-QkG3vmv` |
| --- | --- | --- |
| S | 225 × 300 | 400 × 265 |
| M | 338 × 450 | 599 × 397 |
| L | 450 × 600 | 800 × 530 |
| XL | 576 × 768 | 1024 × 678 |

For that portrait, the K4 `s`, `m`, `l`, `xl`, `src` slots deliver respectively S, L, XL, XL, XL. Live byte downloads confirmed `l`, `xl`, and `src` were identical for that image. For that landscape the fields map S, M, L, XL, XL. These examples are not universal dimensions for all aspect ratios or originals.

| Surface | Requests today |
| --- | --- |
| Gallery lightbox grid and preview strips | Usually `s`; responsive collection grids can select `s`, `m`, or `l` |
| Chapter/artwork viewer and gallery hero | `l`, often with semantic filename and no explicit size segment |
| Zoom and permanent collection slideshows | `xl` |
| Home carousel | `s`; also preloads `m` |
| ImageBar and related responsive strips | `m`, with `s`/`m`/`l` srcsets in applicable components |
| Permanent collection OG, Twitter, SEO image and merchant URLs | `l`; some previews are local static assets |
| Expedition grid and index preview | Direct API Medium; fallback Small, Large, Thumb |
| Expedition viewer, slideshow, and order preview | Direct API Large; fallback Medium, Small |
| `src` | Supported proxy route and manifest fallback; no ordinary visible consumer located in the checked components |

The shared proxy srcsets label `s` as 400w, `m` as 600w, and `l` as 1024w. The `includeXL` option repeats the `l` URL labeled 1600w. Those labels and the layout's default OG size declarations do **not** establish the delivered dimensions. A fill set of 800/1200/1600/2400 would not reproduce today's behavior. [URL helpers](../src/utils/imageProxy.js), [client helpers](../src/utils/imageProxyCore.js), [chapter viewer](../src/components/ChapterGalleryBase.jsx), [grid](../src/components/GalleryLightbox.jsx).

## D Warming

### 9 What runs and where

The server warmer fetches **image URLs**, not rendered pages:

- First ten images from each local `public/carouselPools.json` pool, at `m`.
- IDs found in `src/data/**/landingstones.ts`, at `s`.
- A seeded pool of up to 12 IDs from each eligible gallery `.mjs` under `src/data/Galleries`, at `s`; the first candidate also at `l`.

It deduplicates URLs and filters against the live manifest's public IDs. It uses batches of ten and a 500 ms delay between batches. Its six-hour setting is a **local throttle**, not a schedule. `--force` bypasses the throttle. Only complete success advances its timestamp.

`npm run warm-cache` and `warm-cache:force` invoke it manually; `release:prebuilt` runs it after a successful Netlify publication. Current `build` and `build:fast` do not invoke it. No GitHub Actions schedule is present. The last success recorded in this checkout was November 18 at 22:51:12 UTC: 741 URLs, zero failures. This local file does not establish runs on other machines.

A live Worker cron of `0 6 * * *` still exists, despite the commented local trigger configuration. The downloaded image Worker has no scheduled handler; that cron is not an implemented image warmer.

Warming reaches the Cloudflare location selected for the runner's network. It does not populate every location's Cache API. The audit's public requests reached CMH; that does not identify all past warmer locations. There is no configured geographic fan-out in the script. [Warmer](../scripts/warm-image-cache.mjs), [package commands](../package.json).

### 10 Distinguishing warmers from visitors

The server scripts send `User-Agent: K4-Cache-Warmer/1.0`. The Worker recognizes the case-insensitive `k4-cache-warmer` substring for analytics exclusion and suspicion classification. It is a plain, spoofable label, not a token. **It does not currently suppress origin fetching or cache population.** A future acquisition hook must explicitly honor an acquisition-suppression policy.

There is also **browser preloading**: `warmImage()` creates ordinary `new Image()` requests for nearby chapters and thumbnails; gallery previews and slideshows also preload images. These requests use the visitor's normal browser identity and have no special warmer header or query marker. Expedition previews preload direct SmugMug URLs. If lazy-only means only deliberately viewed images, excluding the server warmer alone will not satisfy it. [Browser warmer](../src/utils/warmImage.ts), [preview strip](../src/components/GalleryPreviewStrip.astro), [chapter viewer](../src/components/ChapterGalleryBase.jsx).

### 11 A week without the warmer

Serving still works through on-demand misses. Less-used or evicted entries can produce slower first views and more origin work. Warming is not a freshness check, a required image store, or a recovery mechanism for obsolete source mappings. Existing long-lived cached copies can remain stale whether warming runs or stops.

## E SmugMug freshness and watermark evidence

### 12 Replacement fields

**Initial audit status, superseded by the owner-access and replacement follow-ups below:** A real before/after Lightroom replacement test had not yet been performed. A replacement ImageKey and replacement action were not supplied during the initial audit. Existing local API key and secret were present, but user access-token and access-token-secret values were empty. Owner-authenticated requests were therefore unavailable at that stage; public API-key reads worked.

| Public API baseline | `LastUpdated` | `Serial` | `ArchivedMD5` |
| --- | --- | --- | --- |
| `ncFcHDM` | `2025-05-01T01:48:45+00:00` | 2 | Absent |
| `Dw9TGRH` | `2026-11-28T05:18:38+00:00` | 0 | Absent |

`ArchivedMD5` remained absent with verbosity 3 and an explicit field filter. The API describes it as the checksum of the untouched uploaded photo. SmugMug documents that `LastUpdated` also changes for property edits, so it is not exclusively a pixel-change signal. Neither field's real replacement behavior was established here. [SmugMug image reference](https://api.smugmug.com/api/v2/doc/reference/image.html).

The eventual test must capture those fields, `Serial`, and current size-detail URLs before replacement, then repeat after processing completes under the same ImageKey. A field absent from public access cannot be a working public-access trigger.

**Deferred prerequisite agreed with Wayne on November 29:** Complete SmugMug owner OAuth authorization when implementation reaches protected-media acquisition. Request `Access=Full` with `Permissions=Read`, store credentials only on the backend, and verify an actual X2 download while the public gallery remains capped at XL. Do not loosen public gallery protection. Reuse authorized access for full-resolution masters only when a print order requires them; print fulfillment is a later project. Authorization and protected-media tests are deferred, not completed. [SmugMug authorization options](https://api.smugmug.com/api/v2/doc/tutorial/authorization.html).

**Owner-access follow-up, November 29:** Wayne completed the local OAuth authorization. The owner identity was verified and a before-replacement snapshot was captured for `i-LCspRF4`. Owner access exposes `DateTimeUploaded` (`2025-09-26T14:39:05+00:00`), `LastUpdated` (`2025-09-26T14:39:06+00:00`), `Serial` (0), and `ArchivedMD5` (`1d0e89b2a5acbe029627817621377327`). This supersedes the initial audit's missing-owner-token limitation. The real after-replacement comparison is still pending; none of these values has yet been proven to change in this test.

The ordinary authenticated size list omitted X2 for this photo, despite exposing the original's metadata and a download link. The explicit `!sizex2large` endpoint returned X2 metadata with `Usable: false`, but its supplied media URL successfully delivered a genuine 707 x 960 JPEG (400,449 bytes). Pixel dimensions were decoded and verified. Both unauthenticated and owner-authenticated downloads returned the same X2 bytes. The gallery remains `LargestSize: XLarge`, `Protected: true`, and `AllowDownloads: false`; no settings were changed. For this tested image, the public XL cap does not prevent direct retrieval of that X2 URL. Do not present owner OAuth as a necessary protection barrier for this particular derivative, or treat the size-list omission / `Usable` flag alone as proof that download is impossible. Other images remain untested.

The completed before snapshot contains S (221 x 300), M (331 x 450), L (441 x 600), XL (565 x 768), and X2 (707 x 960) display JPEGs, source URL hashes, byte hashes, and response headers. No full-resolution master was downloaded. The X2 metadata reports no watermark, and its downloaded image was visually inspected without finding a visible copyright overlay. [Read-only snapshot utility](../scripts/inspect-smugmug-owner.mjs).

**Successful replacement test, November 29:** Wayne supplied `i-rTwWXgw`, waited for the full before snapshot, and then republished it through his normal workflow. The same ImageKey returned new content in the after snapshot. All five JPEG derivatives (S, M, L, XL, X2) had different file hashes and different decoded pixels. Dimensions were unchanged, including X2 at 720 x 960. The API-returned media URL changed for every tested size. No full-resolution master was fetched.

| Field | Before | After |
| --- | --- | --- |
| `Date` | `2025-09-08T13:52:40+00:00` | Unchanged |
| `DateTimeUploaded` | `2025-09-08T13:52:40+00:00` | Unchanged |
| `LastUpdated` | `2026-01-20T22:03:32+00:00` | `2026-11-30T02:03:54+00:00` (November 29, 9:03:54 PM EST) |
| `Serial` | 3 | 4 |
| `ArchivedMD5` | `b08073c45404966b8479380ad6089d67` | `02ee60eeb3d8c04541e9065104beb6d4` |

The implementation should compare the authenticated source checksum with the checksum used for the active R2 generation. Use `LastUpdated` as a candidate-change signal and retain `Serial` as revision evidence; metadata edits can change `LastUpdated` without new image content. Refresh source-size URLs from the API when preparing a new generation instead of assuming the old scraped URLs identify the replacement. Neither upload-date field detected this real replacement. This conclusion is based on one verified replacement, not a guarantee for every SmugMug workflow. Missing checksum/revision information must be surfaced rather than silently declared fresh. [Before/after evidence, including all five derivative hashes and pixel comparisons](image-replacement-test-evidence-2026-11-29.json).

**Old source URL compatibility follow-up:** A different URL returned by the API does not mean the existing scraped URL stops working. For this image, the stored S and XL source URLs still contained revision path `/1/`, while the current API URLs contained `/4/`. Direct requests to each old source URL returned HTTP 301 followed by HTTP 200 with bytes identical to the updated after snapshot. The checked public S and XL proxy responses also matched the updated picture. SmugMug therefore preserves the usability of these old links through redirects; visitors can keep using the same public proxy address. This observation covers the tested requests, not every existing edge or browser cache. Refreshing API URLs during a rebuild avoids relying on the redirect chain, but is not a requirement for old links to remain usable. [Old URL redirect and byte-match evidence](image-source-url-compatibility-evidence-2026-11-29.json).

This test verifies source-change detection and fresh derivative acquisition. It does not verify R2 generation promotion or global edge/browser invalidation; those mechanisms have not been implemented or deployed. A previously cached response can be served without reaching SmugMug and therefore without following its updated redirect.

### 13 Rate limits

Our public API key returned `X-RateLimit-Remaining: 99999` on an early request and a reset of `1795994227`, or November 29 at 23:17:07 UTC. Subsequent reads reduced the remaining count. This is consistent with a roughly 100,000-request, one-hour public application window, but the response did not supply an explicit total-limit header. Redirects can consume additional requests.

Owner-authenticated limits were not measured. SmugMug distinguishes per-user-per-application authenticated limits from per-application public limits and documents HTTP 429 with `Retry-After` seconds on exhaustion. No quota was deliberately exhausted, so that error response is documented behavior rather than an observed failure of this key. The current Expedition adapter does not inspect quota headers or implement a 429 backoff. [SmugMug rate limits](https://api.smugmug.com/api/v2/doc/advanced/rate-limits.html).

### 14 Clean versus watermarked derivatives

**The derivatives are not uniformly clean.** Two images from each Expedition were checked:

| Surface/sample | S | M | L | XL |
| --- | --- | --- | --- | --- |
| Echoes: `Dw9TGRH`, `Bg5KWtk` | Clean | Watermarked | Watermarked | Not exposed in these samples |
| Fiddlers: `VmbmHdH`, `jjkpM3B` | Clean | Watermarked | Watermarked | Not exposed in these samples |
| OBV: `MTnkbbW`, `gcx5g9X` | Clean | Watermarked | Watermarked | Watermarked |
| Permanent portrait: `ncFcHDM` | Clean | Clean | Clean | Clean |
| Permanent architecture: `QkG3vmv` | Clean | Clean | Watermarked | Watermarked |

The first Echoes L JPEG was downloaded and inspected on its own: the copyright watermark is visible inside the image pixels. That is not a K4 HTML overlay. Acquiring or re-encoding those bytes would retain the watermark. This establishes the delivered derivative state, not whether the untouched uploaded original itself contains a watermark.

The deprecated image-level `Watermark` field said `No` on Expedition records whose M and L size details said `Watermarked: true`. Use the specific derivative's metadata and inspect its bytes; do not infer cleanliness from that old field or from membership in a permanent collection. Watermark inheritance for every collected image was not exhaustively tested.

## F Expeditions

### 15 Data and image bytes follow a different path

Astro's server-rendered Expedition pages call `getPublicSmugMugGalleryPage()` in `src/lib/smugmug.ts`. It resolves the configured SmugMug gallery path to an album, reads album metadata, then requests 24 album images per page with expanded size details. It preserves API order and maps keys, titles, URLs, dimensions, and watermark flags into page data. It does not route those images through the permanent collection manifest or image proxy.

Checked galleries were Echoes `SqqxTN` with 247 images, Fiddlers `jMLWV5` with 106, and OBV `hXH8Wx` with 115. All three reported Date Uploaded / Descending. Visible gallery captions use reverse sequence labels such as Image 247; the adapter still carries the API title.

Membership and image metadata have no explicit persistent local cache in that adapter. Shared price options have a 60-second in-memory cache. The SSR pages allow Netlify edge caching with `max-age=0, s-maxage=60, stale-while-revalidate=30`, confirmed live. Consequently some API-derived membership and URLs are cached indirectly in rendered HTML. The sampled direct image responses themselves had `Cache-Control: public, max-age=31536000`; the short HTML cache does not shorten their browser image lifetime.

Expedition like/order systems have their own persistence; that is separate from an image-byte registry. A fill attached only to `/img/` would not acquire the Expedition traffic currently bypassing that route. [API adapter](../src/lib/smugmug.ts), [Expedition route](../src/pages/Other/Expeditions/[slug].astro), [index](../src/pages/Other/Expeditions/index.astro).

## G Platform inventory

### 16 Workers Queues Images and R2

| Item | Verified state |
| --- | --- |
| Workers runtime setting | Account default and image Worker `usage_model` are `standard` |
| Actual Workers billing plan | Unverified: subscription reads returned 403. The zone's Free Website plan is a separate product and does not establish the Workers plan |
| Queues | Account list API works; currently zero queues. No producer or consumer binding on the image Worker |
| Images | No Images binding on the deployed image Worker. Images account-status read returned 403; account-specific activation remains unverified |
| R2 | One listed bucket, `k4studios-audio`; no R2 binding on the image Worker |
| Audio storage | 66 current objects, 60,337,498 bytes, approximately 60.34 MB / 0.06034 GB / 0.05619 GiB; Standard storage, counted in one metadata listing |

Current Cloudflare documentation makes Queues available on Free and Paid Workers plans; Free includes 10,000 operations/day. The empty account listing does not prove a consumer has been provisioned. [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/).

Images transformations of external/R2 images are available on Images Free and Paid plans; Free includes 5,000 unique transformations/month. An Images binding must be added per Worker. Product availability is distinct from a binding already existing in this deployment. [Images pricing](https://developers.cloudflare.com/images/pricing/), [Images binding](https://developers.cloudflare.com/images/optimization/binding/).

R2 includes 10 GB-month of Standard storage monthly. The current audio footprint is about 0.60% of 10 GB if maintained for a full month. This is a current object-size total, not the month's metered storage or operation usage; historical daily peaks and incomplete uploads are not measured by this listing. [R2 pricing](https://developers.cloudflare.com/r2/pricing/).

### 17 D1 databases and registry placement

| Database | ID | Observed size |
| --- | --- | --- |
| `k4-analytics` | `f2c159b0-b0f1-4056-934c-90e9b8a92e14` | 486,858,752 bytes |
| `k4-commerce-live` | `aae2fc13-6b8b-49fd-8716-1cd308c7278e` | 479,232 bytes |
| `k4-commerce-sandbox` | `b59568c8-a6de-43d4-8cf0-9d6ef881dc0f` | 278,528 bytes |

A read-only schema query confirmed `serp_keywords`, `serp_results`, and `image_proxy_fetch_log` in `k4-analytics`. The deployed proxy's `DB` binding points there. Its serving code does not use that database as an origin URL registry, and the schema search found no image-registry table.

A new registry could have its own D1 database and binding; reusing analytics is not required. A separate database is the proposed placement to keep serving state and its migrations separate from analytics retention and commerce records. No database or registry was created.

## Consequences for the lazy fill packet

| Decision | What the current system requires |
| --- | --- |
| Fill on a proxy miss | Distinguish an edge-cache miss from a registry miss; suppress acquisition for server warmers; decide how browser preloads count; account for Expeditions bypassing the proxy |
| Freshness trigger | Supply working owner access if required, perform the real replacement test, and refresh exact derivative URLs; `ArchivedMD5` is absent from the checked public responses |
| Purge on promotion or replacement | Invalidate every relevant edge layer globally and address browser copies; current gallery purge enumeration is not a proven mechanism |
| Clean source acquisition | Check each acquired derivative; Expedition M/L and some permanent L/XL bytes already contain watermarks |

The immediate answer to Wayne's question is therefore: **the cache does not know that the SmugMug image changed. A working replacement workflow must explicitly communicate that change, update the stored source when necessary, and make browsers as well as the edge request the new version.**
