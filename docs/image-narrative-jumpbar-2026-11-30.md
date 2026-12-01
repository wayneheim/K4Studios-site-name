# Narrative grid and static jump-bar thumbnails — November 30, 2026

Follow-up: [collection HTML cache and immediate icons](collection-html-cache-2026-11-30.md). That revision removes the custom deferred icon loader described below, restores direct image URLs for every icon, and adds a 24-hour Netlify HTML cache to the shared collection template. Measurements of the earlier deferred loader are historical.

The Western Narratives Color `/all` audit found no L or XL image downloads in the compiled R2 preview. Migrated grid requests selected S/M WebP. However, the horizontal collection navigation requested 22 unported JPEG icons totaling 835,361 bytes, including off-screen tiles on mobile. Those icons were still using the SmugMug/proxy route.

In the initial desktop DPR 1 sample, migrated image bytes were 149,300 versus 515,023 for the corresponding source JPEGs: 71% smaller. Adding the unchanged navigation JPEGs reduced the savings across those proxy image requests to 27.1%. These are byte comparisons using browser-selected URLs, verified registry sizes, and measured JPEG bodies; they are not a measured 71% reduction in page load time.

The hosted preview also returned the Color page HTML after 8,449 ms and 4,938 ms in two individual checks. Both responses were successful and contained WebP image tags. The route remains server-rendered, with 372 artwork cards, approximately 2.77 MB of decoded HTML and 13,231 elements before these changes. A local gzip comparison was approximately 182 KB; the hosted server used Brotli. Image compression cannot eliminate the delay before the HTML arrives. These two timings are observations, not a statistically controlled benchmark or proof of a specific server-side cause.

## Changes

- Generate fixed WebP icons in `public/jumpbar`, with 224 × 256 pixels, quality 60, and the existing center/15% crop. This covers the jump bars' small desktop and mobile display sizes without downloading normal artwork derivatives.
- Use the same generated asset for each source across all six jump-bar renderers: the commercial collection grid, collection dock, blog collection jump grid, commercial doorway, family doorway, and Western Fine Art hub.
- Pin the eight previously random jump-bar choices: four landscape locations and four WWII portraits/machines. Their larger gallery navigation surfaces retain their existing behavior.
- Use content hashes in icon filenames and a one-year immutable cache policy. Rebuilding a changed icon produces a new URL.
- Defer off-screen icons in the commercial collection strip until they approach its visible area. Include a no-JavaScript fallback.
- Correct the collection grid's mobile `sizes` hint to describe its two-column layout. It previously described a full-width image below 520 px.

The active shared library contains 74 icons totaling 523,726 bytes. An individual page uses its own subset. The files are prebuilt locally: icon requests use static delivery, with no image proxy, runtime image conversion, or serverless rendering. They still consume normal hosting bandwidth and requests.

The hosted header check caught the site's later global Netlify rule overriding `_headers`. A specific `/jumpbar/*` rule now follows that global rule in `netlify.toml`. Hosted sample responses confirmed `public,max-age=31536000,immutable` after the configuration-only update.

## Maintenance

Run `npm run gen:jumpbar` after adding a jump-bar image. Existing generated files are reused. Run `npm run gen:jumpbar -- --refresh` to explicitly rebuild the icon snapshots from current display sources, then build and deploy the site normally. Both commands preserve the eight pinned image choices. To choose a different image for one of those eight destinations, change its source ID in `src/data/jumpbarThumbnails.generated.json`, regenerate, and review the result.

The generator reads existing navigation configuration, not every artwork in its galleries. It uses local verified M display files when present and otherwise reads the display preview Worker directly. It makes no Netlify function calls and does not enroll artwork into the R2 migration. It is not added to the automatic build command.

The full artwork registry and R2 serving flags are separate. Existing JPEG artwork endpoints remain usable. Production R2 stays disabled during this preview work.

## Evidence

- `image-narrative-all-audit-before-2026-11-30.json`: compiled artifact browser requests, local layout/HTML observations, Color and Black & White grids.
- `image-narrative-all-bytes-2026-11-30.json`: actual unported JPEG byte counts and dimensions, R2 conversion byte comparisons, and the two hosted page observations.
- `jumpbar-artifact-verification-2026-11-30.json`: generated-file format/dimensions/hashes, shared page coverage, navigation labels/links, and static cache-header checks.
- `image-narrative-all-audit-after-2026-11-30.json`: compiled desktop/mobile browser checks, WebP grid selection, deferred icon loading, horizontal scrolling, and no-script fallback.
- `image-narrative-html-cache-2026-11-30.json`: two consecutive preview HTML cache misses and one production cache miss. Production also reported `CF-Cache-Status: DYNAMIC`. The repeated preview request waited 3,729 ms for headers; the production check waited 8,264 ms. No HTML cache policy or SSR route flags were changed in this patch.

Browser checks use loopback delivery and block external analytics/function requests. Grid images in those checks are synthetic fixtures with registry dimensions; static jump-bar icons are the actual generated files.

The complete Narrative navigation set is now 242,098 bytes, shared across pages. In the compiled browser sample, initial static icon bytes were 170,174 on desktop and 68,752 on mobile; 10 and 22 icons, respectively, remained deferred. Before the patch, 835,361 bytes of unported JPEG icons alone were fetched on both. Normal grid downloads remained S/M WebP, with no L or XL requests. A page using a different representative icon can have slightly different totals.

Static conversion of the standard `/all` pages is feasible but separate from this patch. Their source is repository gallery data; the request-time input in the shared collection template is the `theme` query. That behavior must be retained through prebuilt theme routes or browser filtering before removing SSR. The chapter `[id].astro` routes checked for Western Narratives are already static. API-driven Expeditions and transactional endpoints need individual review.

Cloudflare can alternatively cache the rendered public collection HTML through targeted Cache Rules or Worker caching. It does not cache HTML by default. Cache hits can avoid another Netlify SSR render, while misses still render the page. Theme query variants must stay separate and publication must invalidate the affected cached HTML. Neither Cloudflare HTML caching nor static conversion was enabled in this change. See Cloudflare's [default cache behavior](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/).

## Preview delivery

Verified preview: https://image-r2-test-20261130--k4studios.netlify.app/

Final draft deployment: `6b0d2a3865e5856791413efc`, November 30 at 2:48 a.m. EST. Final hosted verification checked the Narrative page, two actual WebP icons and their cache headers, the homepage, and production deployment metadata. Production remains `6b0d19e4b36a46869ae6a181`; R2 is not enabled on production. No Netlify cloud build was triggered. Receipts: `image-narrative-jumpbar-deployment-2026-11-30.json` and `image-narrative-jumpbar-draft-verification-2026-11-30.json`.
