# Netlify function usage investigation

Wayne's dashboard shows approximately 94K serverless requests for November, versus 31K in October and 38K in September. The authenticated account metadata confirms a 125,000-request serverless allowance and a separate 1,000,000-request Edge Functions allowance. Capability fields reporting `used: 0` are not reliable live usage values; they contradict the dashboard and must not be presented as current consumption.

## Alert-window reconciliation (added at approximately 11:30 PM Eastern)

The initial route analysis below identifies a large ongoing consumer, but **does not explain a 50%-to-75% jump between tonight's emails**. That attribution was premature.

Wayne supplied 8:46 PM for the 50% email and 9:35 PM for the 75% email. The actual dashboard billing endpoints were subsequently located in Netlify's management-app client and queried using the saved login. The current account daily ledger sums exactly to the `siteUsage` counter: **95,059 of 125,000 requests**, leaving **29,941**. Today's recorded usage is **5,753 requests**, approximately 4.6% of the allowance for the entire day. The dated ledger first exceeds 62,500 requests (50%) on **November 23**, and first exceeds 93,750 (75%) on **November 29**.

The K4 all-context hourly metrics record **226 requests in the 8 PM hour** and **99 in the 9 PM hour**, 325 across the two full hours covering the alerts. A range query for 8:46–9:35 returned 99 aggregated requests, but the backend appears to retain hourly granularity; it must not be represented as an exact event count for those 49 minutes. The current preview-branch metrics report three SSR and three pricing invocations. These are counter snapshots and may lag recent traffic.

The evidence does **not** show 25–50% of the allowance consumed in 49 minutes. The email delivery timing and the dated usage ledger disagree. Delayed notifications or historical usage backfill could explain this, but the provider's internal notification cause is unverified. Do not claim a confirmed notification bug, a runaway image batch, or the old Merchant route as the cause of the alleged short-window increase.

All current production functions on the account's accessible sites were checked for recent traffic. Other sites returned no recent production log records; K4 had the modest hourly counts documented in the evidence. No active local warmer/crawler/test loop was found. The old image warmer's checkpoint predates tonight; the running Image Manager preview has its optional cloud poller disabled and does not call Netlify runtime routes. The image batch's source requests go directly to SmugMug and its storage requests go to Cloudflare.

Evidence: [billing ledger and alert reconciliation](netlify-alert-reconciliation-2026-11-29.json), [cached SSR hourly analysis](netlify-ssr-hourly-evidence-2026-11-29.json), [all current production functions across account sites](netlify-account-recent-function-traffic-2026-11-29.json). No live website requests or deployments were made for this reconciliation.

Local builds avoid Netlify build minutes, but do not prevent deployed server-side pages from invoking Netlify Functions. The image batch encoded with local Sharp and transferred through Cloudflare R2/Workers, rather than Netlify Functions. The full Netlify image preview also includes the site's existing SSR routes, so hosted preview testing can consume runtime invocations. All agent-hosted browser tests and deployment processes were stopped when Wayne raised the function-usage alert. Subsequent inspection used management/logging APIs only.

## Measured recent traffic

The K4 site's default-branch function logs were read for the 24-hour window ending November 29, 2026, at approximately 11:14 PM Eastern. These are observed log records, not a complete account-wide monthly billing reconciliation.

| Function / category | Observation |
| --- | ---: |
| `ssr` | 5,738 completion reports; 5,798 distinct request IDs across line/report records |
| Internal Merchant sketch routes within SSR | 4,663 distinct request IDs with matching route log lines |
| Gallery `/all` routes within SSR | 68 distinct request IDs with matching cleanup log lines |
| Expeditions within SSR | 71 distinct request IDs with matching route log lines |
| `pricingConfig` | 307 completion reports / distinct request IDs |
| `seriesRegistry` | 21 completion reports / distinct request IDs |
| `engrainedData` | 15 completion reports / distinct request IDs |
| `smart-404`, `smart-404-lookup`, `editionState`, `image-like` | No returned log records in this sample |

The leading measured route family is internal Merchant sketch rendering: roughly 80% of observed SSR request IDs. Categories based on application log messages do not cover every invocation, can overlap, and are not a substitute for exact per-function billing metrics. The eight candidate functions were checked; this is not an inventory of every site's traffic.

## Source of repeated work

[`src/pages/internal/merchant-sketch/[...artwork].astro`](../src/pages/internal/merchant-sketch/[...artwork].astro) explicitly sets `prerender = false`, `Cache-Control: no-store`, and `X-Robots-Tag: noindex`. Each allowed internal request loads artwork and renders `GalleryShellCore` with `merchantSketch` enabled.

[`netlify/edge-functions/smart-404-edge.ts`](../netlify/edge-functions/smart-404-edge.ts) handles public `-sketch` URLs by fetching the base artwork page and the internal Merchant page, rewriting the Merchant schema and public URL layers, then returning another `Cache-Control: no-store` response. Repeated public visits/crawls therefore repeat the internal serverless render. The observed logs establish the route family, not the identity of the caller; they do not prove all requests are Googlebot.

Many dedicated gallery `/all` routes and Expeditions also explicitly use SSR, but their identified route-log counts are substantially smaller in this sample. The catch-all SSR route can also handle misses; not every request produces a route-specific line.

## Next correction

Prepare a build-time Merchant representation that preserves the existing public product URLs, prices, offers, canonical/schema content, editorial filtering, and direct JPEG image links. Serve those saved HTML representations without the internal per-request SSR render. Preserve the internal route's indexing/access behavior. Validate locally against saved fixtures, including hidden/no-Sketch artwork and the separate limited-edition representation, before a production change.

For function-free image testing, prepare a static-only draft with the required gallery `/all` pages generated locally and no serverless/edge bundles uploaded. Do not describe the current full-site draft as function-free. Expedition live API views and other dynamic tools require a separate explicit scope decision in such a draft.

No production rendering, caching, Merchant route, or deployment was changed as part of this investigation. Homepage responsive-size and over-warming findings remain pending; no compression settings were changed.

Evidence: [candidate-function logs](netlify-function-log-audit-2026-11-29.json), [SSR route categories](netlify-ssr-log-audit-2026-11-29.json). Raw logs are kept only in the ignored local work directory and are not included in these reports.

Reference: [Netlify Function Metrics](https://docs.netlify.com/manage/monitoring/function-metrics/) distinguishes function invocations from other usage; [Functions usage and billing](https://docs.netlify.com/build/functions/usage-and-billing/) describes separate runtime billing and plan-dependent allowances.
