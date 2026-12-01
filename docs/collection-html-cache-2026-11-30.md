# Collection HTML cache and immediate jump-bar icons

Wayne authorized the simplest change that improves these pages and reduces function usage, then requested a longer cache life because the collections rarely change.

The shared `CommercialCollectionAllPage.astro` template now sets a 24-hour Netlify CDN cache with the durable cache enabled and a 60-second stale-while-revalidate window. Its 29 public collection routes retain SSR for the first cache miss and preserve their existing theme-filter URLs. Cache hits reuse HTML instead of invoking SSR again. Other existing Netlify Edge Functions can still run; this does not eliminate all function traffic.

Browser HTML responses remain revalidating (`public, max-age=0, must-revalidate`), while `Netlify-CDN-Cache-Control` controls the shared cache separately. `Netlify-Vary: query` keeps query variants separate. No custom cache ID is set, so Netlify's normal deployment invalidation remains active. A new deployment invalidates that context's cached HTML immediately rather than waiting for the 24-hour TTL. See [Netlify's caching documentation](https://docs.netlify.com/build/caching/caching-overview/).

This was chosen over converting all 29 routes to static output because it preserves request-time theme filtering and the Native American narrative aliases with a small shared-template change. Cloudflare configuration and Workers were not changed. Checkout, API-driven Expeditions, chapter routes, analytics, and the Merchant feed are outside this cache change.

The earlier custom jump-bar loader has been removed. It created `<img>` elements without `src` and assigned their URLs only after JavaScript and intersection checks ran, which could flash broken-image placeholders even when image bytes were already cached. Every icon now has its static `/jumpbar/...webp` URL directly in the HTML, uses ordinary browser image loading, and works with JavaScript disabled. The one-year immutable icon policy and content-hashed filenames remain. The old 69 KB initial mobile estimate depended on the removed custom loader and is superseded by the current browser evidence; the complete shared 31-icon strip is 242,098 bytes.

The first request after a deployment or an expired/missing cache entry can still pay the SSR render cost. This change does not claim to reduce the page's DOM size, parsing work, or every visitor's total load time by the same percentage as the measured HTML response improvement.

Verification artifacts:

- `collection-html-cache-local-2026-11-30.json`: compiled SSR headers and exact artwork membership for the full collection and two distinct themes.
- `collection-html-cache-hosted-2026-11-30.json`: actual CDN cache statuses, first/repeat/refresh timings, and query isolation on the hosted preview.
- `jumpbar-browser-cache-2026-11-30.json`: real icon decoding without JavaScript, and browser cache reuse on refresh at desktop/mobile widths.
- `image-narrative-all-audit-after-2026-11-30.json`: normal desktop/mobile image-size selection and immediate static icon URLs.

Local browser checks block external DNS or intercept external requests. Hosted verification requests only a small fixed set of HTML URLs; it does not crawl the site or load analytics/images.

## Verified result

Draft `6b0d2d7a9c66e431c50779ec` was uploaded November 30 at 3:06 a.m. EST to https://image-r2-test-20261130--k4studios.netlify.app/. Production remains `6b0d19e4b36a46869ae6a181`, with production R2 disabled. No Netlify cloud build or Cloudflare deployment was used.

The first uncached ordinary page waited 8,659 ms for response headers and reported a stored cache miss. The immediate repeat waited 52 ms, a browser-style refresh (`Cache-Control: max-age=0`) waited 107 ms, and the ordinary page requested after both themes waited 49 ms. All three reported `Netlify Edge: hit` with approximately 86,400 seconds of TTL. These are HTML response timings from this test, not total page-load benchmarks.

The two themes returned exactly their expected 78 and 63 visible artworks, versus 372 for the full page. Each theme's repeated request was a cache hit (64 ms and 57 ms); the full-page hash remained unchanged after those theme requests. Theme responses retained `noindex, follow`. A final separate check also reported a durable-cache hit when an edge copy was missing.

At both 1,350 px and 390 px browser widths, all 31 real static icons decoded with JavaScript disabled and all 31 were served from the browser cache on refresh. The icon URLs are present before JavaScript runs. The entire strip is 242,098 bytes and keeps its one-year immutable policy.

The desktop/mobile grid checks, shared icon artifact checks, exact-theme HTTP checks, homepage checks, canonical/public-link audits, and SSR/Merchant guards passed. One concurrent homepage missing-image run exceeded its request-count assertion; the isolated rerun passed all six cases. The homepage fallback implementation was unchanged in this revision; the assertion now includes its request details if that intermittent check fails again.

Deployment and verification receipts are `collection-html-cache-deployment-2026-11-30.json`, `collection-html-cache-hosted-2026-11-30.json`, and `image-narrative-jumpbar-draft-verification-2026-11-30.json`.
