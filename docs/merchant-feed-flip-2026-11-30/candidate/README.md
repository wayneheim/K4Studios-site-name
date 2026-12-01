# Merchant feed candidate report

Gate: **PASS**

| Metric | Before | Candidate |
|---|---:|---:|
| Total | 3088 | 8108 |
| Open | 3088 | 6750 |
| Limited | 0 | 1311 |
| Engrained | 0 | 47 |

- Retained: 2592
- Added: 5516
- Deleted: 496
- Retained unexpected field changes: 0
- Removed Sketch items for limited-lane artwork: 496
- Removed for Chronicle/Legend registry lane: 490
- Removed because linked Engrained is limited: 6
- Engrained product exclusions: 0
- Engrained data warnings: 1

AP variants are intentionally excluded. Candidate generation never overwrites the public feed without `--publish`.

## Promotion guard

- Regenerate/review candidate: `node scripts/generate-merchant-products.mjs`
- Promote feed and product sitemap: `node scripts/generate-merchant-products.mjs --publish`

Do not publish before local landing-page validation. After promotion, the normal build must use explicit publish mode (or an equivalent reviewed promotion step) to keep both public artifacts synchronized.
