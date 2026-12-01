# Homepage image sizing and R2 preview

Homepage preview images now prefer the M slot. Ready images use their existing R2 WebP; unported images use JPEG at the same slot. A failed medium WebP tries medium JPEG before a declared L JPEG fallback. No homepage preview selects L from `srcset`, speculatively preloads it, or requests XL.

## Confirmed causes

- The featured collection card advertised L in its responsive source set. It also created S, M, and L preload requests, including from the hidden desktop/mobile duplicate.
- The carousel displayed S and separately warmed M. It now displays M directly and lets normal browser loading handle those images.
- Sidebar and mobile story images now request M. Their duplicate warm calls were removed. The homepage's hidden desktop sidebar does not create image requests on mobile, and inline mobile images are removed/reinserted cleanly across the desktop breakpoint.
- Homepage navigation tiles retain S thumbnails; their speculative L click-through warming is disabled on the homepage. Chapter navigation preloading was not changed.

The shared fallback handler accepts only a same-image, same-origin L fallback from a failed M request. It preserves the existing WebP-to-same-size-JPEG recovery first and stops after L fails, preventing a retry loop. Unrelated images without the declared fallback retain their existing behavior.

## Verification

- Six shared image-delivery unit tests passed.
- Development and compiled-artifact browser checks passed at desktop DPR 1 and 2 and mobile DPR 3. Normal cases made zero L/XL requests; side images and carousel used M. Failure cases verified M WebP → M JPEG, then L only after medium failure, and no repeated retries when all files fail. A breakpoint round-trip did not duplicate mobile images or load a hidden desktop sidebar.
- Browser fixtures were synthetic JPEG/WebP images and all external/function requests were blocked. These checks verify URL selection, decode, and fallback behavior; their byte sizes are not artwork savings measurements.
- Two real files from the existing display-only R2 Worker returned HTTP 200 `image/webp`, source `r2`: `i-7Mzzbvp` M is 599×415 and 34,620 bytes; `i-rTwWXgw` M is 450×600 and 12,698 bytes. No new conversion or Worker deployment was performed.
- The local full artifact build, public sanitizer, canonical-host audit, public-link audit, SSR guard, and guards for 3,088 static legacy landings plus 8,108 offer landings passed. The already published Merchant feed and sitemap hashes are preserved.

The compiled homepage has one pre-existing React 418 hydration warning from `VideoModalCta`. Component isolation reproduced it in the previous production build and the updated R2 build with identical widget source hashes; the inspected image components produced no isolated errors. The image checks permit that single documented warning and reject any increase or other runtime error. The video widget was left unchanged.

## Scope and status

The refreshed [R2 preview](https://image-r2-test-20261130--k4studios.netlify.app/) was uploaded from the local build on November 30, 2026 at 2:11 a.m. EST (deploy `6b0d205e48c955d219b8c7ca`). Its final delivery check read one homepage and two medium image URLs: the homepage returned 200 with draft `noindex` headers and M WebP sources without L in `srcset`; both image paths returned 200 WebP from R2 with the verified dimensions/bytes above. Netlify's management API confirmed the live production deployment remains `6b0d19e4b36a46869ae6a181`.

Production readiness remains disabled. This is an isolated R2 draft built from the current website, including the completed Merchant changes. It uses the existing display-only preview Worker, blocks indexing in its draft configuration, and does not activate production image serving or publish the Stats manager. No Netlify cloud build is used.

Evidence: `image-home-size-baseline-2026-11-30.json`, `image-home-size-after-2026-11-30.json`, `image-home-size-verification-2026-11-30.json`, `image-home-size-built-verification-2026-11-30.json`, `image-home-hydration-isolation-2026-11-30.json`, `image-home-r2-assets-2026-11-30.json`, `image-home-r2-build-2026-11-30.json`, `image-home-r2-deployment-2026-11-30.json`, and `image-home-r2-draft-verification-2026-11-30.json`.
