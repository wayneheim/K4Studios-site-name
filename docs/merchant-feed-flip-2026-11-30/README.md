# Merchant feed migration — staged rollout

**Current status:** Wayne approved the normal interface and explicitly authorized publishing the prepared feed without further page work. The extra menu and selection decorations remain removed. The replacement feed is now live at the existing URL, with 8,108 items in 3,134 artwork groups. Google fetch/processing is not yet confirmed. Wayne accepted the temporary mismatch on old `-sketch` links until Google updates; the legacy interface remains unchanged and its current-feed URLs remain static.

The ordinary chapter flow was inspected locally through Order → the 11×14 $150 Add to Cart row → Cart, confirming the stored product, image, quantity, and unit price. See `normal-cart-flow-inspection.json`. Outbound requests were blocked and no checkout was submitted.

This change prepares static chapter variants and a static bridge for the existing Merchant catalog. Wayne approved the corrected draft and explicitly instructed its production promotion. Merchant processing and confirmation that items serve on the new links remain external rollout gates.

## Production promotion

On November 30, 2026 at 1:25 a.m. EST, the exact approved deployment `6b0d14d869562deeb7227b43` was promoted to [www.k4studios.com](https://www.k4studios.com) using Netlify's existing-deploy publish API. No rebuild, file reupload, or feed-content change occurred. The previous production deploy was `6b0bc354638569c7b3679d9d`, recorded for rollback.

Production verification made four HTTP reads: the known legacy Sketch landing, the normal-cart offer chapter, homepage, and feed. All returned 200. The Sketch response confirmed `static-bridge`; the chapter retained the normal Order button without the rejected UI; no preview `noindex` header or robots meta remained on these public pages. The live feed still contains 3,088 items and matches the archived SHA-256 exactly. The prepared 8,108-item replacement is not published.

See `production-promotion-before.json`, `production-promotion.json`, and `production-delivery-verification.json`. Netlify's [restoreSiteDeploy endpoint](https://open-api.netlify.com/#tag/deploy/operation/restoreSiteDeploy) publishes an existing deploy.

The draft is built from the current working tree, which contained other changes before this Merchant work. Those changes were preserved. No commit was made, and R2 image delivery remains disabled in this artifact.

## Feed publication

On November 30, 2026 at 1:39 a.m. EST, the exact reviewed `candidate/google-merchant-feed.xml` and `candidate/product-sitemap.xml` bytes replaced their public counterparts in the existing prebuilt site. No Astro build or Netlify cloud build ran, and page sources and the legacy interface were unchanged. Netlify production deploy: `6b0d19e4b36a46869ae6a181`; previous deploy for rollback: `6b0d14d869562deeb7227b43`.

The live [Merchant feed](https://www.k4studios.com/google-merchant-feed.xml) and [product sitemap](https://www.k4studios.com/product-sitemap.xml) match the reviewed SHA-256 hashes exactly. Verification counted 8,108 items, 3,134 groups, 6,750 open offers, 1,311 Chronicle/Legend offers, and 47 Engrained offers. It confirmed 2,592 retained IDs with unchanged titles/images, 5,516 additions, and 496 deletions. All new landing links avoid the `-sketch` suffix, no group mixes open and limited offers, and `i-ncFcHDM-sketch` is absent. A known legacy landing still returns `static-bridge`.

Evidence: `feed-publication.json` and `feed-publication-verification.json`; the immediately previous XML files are preserved in `feed-publication-before/`. The next external step is refreshing the existing Merchant Center source or waiting for its scheduled fetch, then checking processing and serving. No claim of Merchant approval is made.

## Reviewable draft

Corrected draft uploaded from the local prebuilt artifact on November 30, 2026 at 1:22 a.m. EST, with no Netlify cloud build and no production promotion:

- [Draft homepage](https://6b0d14d869562deeb7227b43--k4studios.netlify.app/).
- [Foundation 11×14 / $150 offer URL — normal Order and cart interface](https://6b0d14d869562deeb7227b43--k4studios.netlify.app/Galleries/Painterly-Fine-Art-Photography/Facing-History/Civil-War-Portraits/Color/i-C5ZGjMH/print/foundation-11x14-lustre).
- [Existing Sketch landing — static bridge](https://6b0d14d869562deeb7227b43--k4studios.netlify.app/Galleries/Fine-Art-Photography/Architecture/Gallery/i-2NT6fPf-sketch).
- [Netlify deployment details](https://app.netlify.com/projects/k4studios/deploys/6b0d14d869562deeb7227b43).

Exactly three hosted HTTP reads checked those pages. All returned 200 and `X-Robots-Tag: noindex`; the legacy page returned `X-K4-Merchant-Transport: static-bridge`. The variant response contains the original Order button and none of the rejected selection UI. Cross-lane browser testing and the actual SSR smoke test ran locally, with outbound requests blocked. `draft-deployment.json` and `draft-delivery-verification.json` record this corrected upload and delivery. The superseded draft's receipts are retained separately as `previous-draft-6b0d0ed728e2ac166cbf098f.json` and `previous-draft-delivery-6b0d0ed728e2ac166cbf098f.json`.

## Archived revert

The live XML was downloaded before changing feed generation. Its bytes match the original local public feed exactly: 3,304,032 bytes, 3,088 items, SHA-256 `02c390d5635deb41e62a7942498286f56aa565523b86ce771ce3fb2fee1a1955`.

- `archive/google-merchant-feed.live-before.xml` is the verbatim feed revert.
- `archive/google-merchant-feed.local-before.xml` independently preserves the prior local file.
- `archive/product-sitemap.local-before.xml` preserves the existing local product sitemap.
- `archive/archive-receipt.json` records acquisition and hashes.

## Final candidate

| Lane | Before | Candidate |
| --- | ---: | ---: |
| Open | 3,088 | 6,750 |
| Chronicle / Legend | 0 | 1,311 |
| Engrained | 0 | 47 |
| Total | 3,088 | 8,108 |

Of the original IDs, 2,592 remain and 496 are deleted. There are 5,516 new items. Retained IDs, titles, image links, prices, and descriptive fields are unchanged; their links identify the corresponding offer on chapter paths. Group/material/series metadata is added. `candidate/merchant-feed-diff.json` contains the exact per-item field changes, additions, removals, warnings, and page-side exceptions.

The removed items are 490 Sketch offers for Chronicle/Legend artwork and six Sketch offers whose linked Engrained edition makes the artwork limited. The six paper pages still require the separate availability correction requested by Wayne: `i-6PzCQW9`, `i-Q2NXpjG`, `i-6VQKFs5`, `i-N226DMX`, `i-JqwF5sW`, and `i-73H3wLV`, all under `/Galleries/Painterly-Fine-Art-Photography/Landscapes/By-Location/West/Gallery`. These open offers are excluded from the new feed regardless of the page-side exception.

Forty-six Engrained products share the paper artwork's group ID. `i-Spk5gdH` (Longing and Regret, 16×36, $2,000) lacks a linked paper identity and is included under its own group. Its underlying data needs a link if it represents another paper artwork. Artist proofs are outside the approved price rungs and are excluded.

## Serving behavior

Variant links use `/chapter/i-ID/print/product-key`. Each is a physical HTML file built from the shared catalog, pricing, registry, and gallery data. Its initial structured data contains one Product with one Offer at the advertised variant's price and its canonical URL. The chapter retains its regular Order button and cart: each size/price row has quantity controls and Add to Cart. No new menu, selection control, badge, highlighting, automatic series expansion, or automatic cart insertion is added. Chapter navigation clears the previous offer's path.

Matching feed/schema/HTML content alone does not prove Merchant approval of the existing price presentation. Wayne directed publication of the prepared feed without further interface work; Merchant processing and approval remain to be checked after fetch.

The 3,088 archived `-sketch` URLs also have physical HTML. For those known paths, the existing Netlify edge handler forwards to the static file instead of fetching the internal SSR template. An artifact guard refuses deployment if any archived landing or candidate variant file is absent. Unlisted legacy paths retain their existing repair behavior until the separately approved retirement.

This removes serverless SSR work for the known Merchant landing URLs. The existing Netlify Edge Function still executes. Other site SSR routes, commerce requests, bandwidth, and edge usage continue normally. Static price/availability changes require rebuilding and publishing the affected artifacts.

Netlify documents that Edge Functions run before redirects and that `context.next()` retrieves the next response in the request chain. The draft delivery check must therefore confirm the static bridge response on the platform as well as checking files locally: [request chain](https://docs.netlify.com/resources/troubleshooting/request-chain/) and [Edge Functions API](https://docs.netlify.com/build/edge-functions/api/).

## Rollout gates

1. **Complete:** Wayne reviewed the corrected normal-cart draft and authorized its production promotion. The static bridge and variant pages are live with the current public feed unchanged. No Netlify cloud build was used.
2. **Complete:** Wayne explicitly authorized publication of the prepared feed and product sitemap. The reviewed bytes were copied into the existing build and deployed without rebuilding. The public name remains `/google-merchant-feed.xml`, so the Merchant data-source URL does not change. Future generator changes must still use an explicit reviewed promotion step (`node scripts/generate-merchant-products.mjs --publish` or equivalent).
3. Wayne logs into Merchant Center and refreshes the configured feed, or waits for its scheduled fetch. The source URL can remain unchanged. Verify the processing result, sample landing prices, and that replacement items are actually serving on their new links.
4. Only after step 3 confirms serving, retire the `-sketch` interface. This change does not disable it. Upload success alone does not satisfy the gate.

If rollback is needed, restore the archived feed and product sitemap and keep the static bridge reachable. Do not remove links that Merchant still advertises.

## Verification evidence

- `candidate/README.md` and `candidate/merchant-feed-diff.json`: feed counts and exact diff.
- `scout-artifact-verification.json` and `browser-verification.json`: historical checks of the previous UI. These do not validate the corrected cart build.
- `normal-cart-artifact-verification.json`: rebuilt page integrity, inventory, exact Offer prices, grouping, preserved links, static bridge behavior, and absence of the rejected UI. These checks do not approve Merchant price visibility.
- `normal-cart-browser-verification.json`: actual Order → Add to Cart → Cart behavior across five lanes and a mobile sample, correct product/price/quantity, chapter navigation, homepage and one actual local SSR response. Local image placeholders and blocked outbound requests isolate the checks from hosted function usage.
- Build logs are under ignored `tmp/merchant-feed-flip-*.log`.

The corrected local build, sanitizer, canonical-host audit, public-link audit, and SSR/static-file deployment guards passed. All 8,108 variant and 3,088 legacy pages passed the new artifact checks. Six actual browser cases passed (five lanes on desktop, plus open on mobile), including exact Add to Cart values and the Cart view. The homepage and one actual SSR route passed locally. The unchanged catalog/static-bridge helpers also retain their prior eleven-test pass. The actual Netlify edge bundler passed after moving the generated bridge inventory into the edge-function source folder; the deployment guard checks that its generated copy exactly matches the page inventory.

Merchant feed publication status: **replacement live and verified**. Merchant fetch/processing status: **not yet confirmed**. Production deployment status: **live and verified**. Legacy retirement status: **waiting until replacement items serve; no legacy interface changes authorized now**.
