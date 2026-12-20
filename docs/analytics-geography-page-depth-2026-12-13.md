# Geography page-load breakdown release

Published to `k4-analytics`, version
`7387b748-f5ea-41f3-b99e-732340edd0e3`.

Visitor geography now shows location, visitors and page loads. Image viewer
geography shows location, viewers, page loads and images viewed. Opening a
page-load number shows anonymous status/depth groups, for example three new
visitors with one load each, combined across sessions in the selected window.
Country and US-state rows include page totals. All locations returned by the
existing query are shown, fixing the previous unlabelled twenty-city cutoff.

The live Nashville record has one visitor, ten recorded page loads and five
image views. Eight image-viewing sessions in the saved current-day snapshot
have no recorded page-load event. These show unrecorded, not zero/one actual
page. Reloads count; distinct URLs cannot be recovered from the current
per-session counter alone. Counts are evidence of recorded browsing depth,
not proof that a visitor is human or automated.

Entry visit details include the same recorded page count. The legend explains
unknown engagement, and Continued/Chapter tooltips state their definitions:
two tracked loads (including reloads), and reaching a chapter (including
direct entry). No new classification/exclusion rule was added in this release.

## Implementation and validation

The existing compact daily-session query aggregates page counts per visitor,
location and cohort; visitor status retains the existing selected-window
precedence. Sessions across midnight are deduplicated. A shared helper groups
equal-depth anonymous visitors for compact display. No IDs are sent in page
depth details. No raw-history query, extra D1 statement, new event/schema or
projection rebuild was introduced.

Geography, entry engagement, visitor mix, Armature, wall preview and the
existing crawl regression checks passed. Cases include repeated sessions,
cross-midnight sessions, date windows, visitor versus image-viewer cohorts,
missing counts, more than twenty locations, escaping and existing shopping
badges. The summary batch remains exactly nine read-only statements.

Live D1 validation: two read-only executions of the updated geography SQL,
370 rows read each, zero rows written. The final query took 1.3982 ms as
reported by D1. These are validation measurements, not a daily traffic budget.

Local Chromium checks at 1280px and touch-enabled 390px passed with zero
JavaScript errors, zero horizontal overflow, and zero requests when expanding
the counts. Mobile grid/table sizing was adjusted to keep the added columns
and popovers reachable. Preview used the saved corrected data; authenticated
production HTML was not retrieved using fallback/source credentials.

Wrangler confirmed uploaded/deployed messages and the current version ID
above, using saved OAuth from `cloudflare-worker` with the analytics config
explicit. No Netlify deployment or public cache purge was needed. Reload the
existing authenticated dashboard to see the new rendering; existing saved
data works immediately without another analytics update.

## Serving and invocation inventory

Public SSR routes added/changed: none. Public page/image serving, cache
policies and Netlify functions are unchanged.

Admin lane: existing authenticated `/__k4stats*` HTML and dynamic endpoints;
V3 remains server-rendered with `Cache-Control: no-store, no-cache,
must-revalidate`, TTL zero and existing failure responses. Added recurring
Cloudflare invocations/day: zero. Added Netlify invocations/day: zero.
Opening counts performs no request. Existing admin daily request volume was
not remeasured; no fabricated baseline is reported. The feature adds no
event writes and keeps the existing nine-query summary batch.

The separate automatic-retention proposal is still approval-stage only;
this release creates no scheduled cleanup or timer.

## Follow-up: visitor without a page load

Wayne questioned the eight image-viewing sessions with no accepted page load.
The saved raw snapshot showed that seven had page-view events, but the crawl
filter excluded those events while accepting later chapter events. A populated
`previous_page` on the later event incorrectly exempted it from the signature.
The eighth had only a chapter event with the same signature. Describing all
eight as simply unrecorded telemetry was too broad.

The signature still requires the exact observed Linux/Chrome UA, homepage
referrer, matching content path, absent document/entry attribution and absent
campaign attribution. `previous_page` alone no longer bypasses it. Commerce,
verified-bot and activity-cookie ingestion boundaries remain. Regression checks
cover related events arriving in separate cursor batches and the actual
collector refusing both before any DB call.

Corrected Worker version: `674efbae-a2a4-41dd-83ff-4dc16a3aa559`; Wrangler
confirmed upload/deployment. Today's current raw snapshot and summaries were
backed up separately under
`local-backups/d1-2026-12-13/filter-consistency-repair/`. The production updater
recomputed only today's derived rows locally; the tested guarded SQL import
then replaced those rows without deleting raw events or resetting the cursor.
All six live tables and the cursor were independently matched to the plan.

Verified totals: **18 visitor IDs, 27 recorded page loads, 6 image views**.
There are no remaining zero-page-load sessions in the corrected snapshot.
Actual correction: **221 D1 writes**, bringing all incident maintenance to
**18,731 writes**, below the existing 20,000-write cap. Geography display and
the existing admin/no-store serving inventory above remain unchanged; no
new routes, schedules, Netlify calls or public SSR changes.

## Follow-up: remaining unknown traffic and row colors

Auditing all remaining sessions found eight `/Videos/` entries with the exact
same observed Linux/Chrome crawl signature. The earlier positive path list
had omitted the video section. Public-content matching now covers valid
public paths, including future sections, while excluding private/admin/API/
tracking/asset paths. Other fingerprint, attribution and commerce/activity
boundaries are unchanged. Tests include video/future routes and internal-path
exclusions; the existing ingestion, geography and engagement checks passed.

Version `0702641d-f25b-44c8-b8c5-f6885f4687f4` deployed this coverage fix.
Today's next raw/summaries snapshot is backed up under
`local-backups/d1-2026-12-13/public-path-consistency-repair/`. A guarded,
locally tested summary replacement cost **164 writes**, preserved all raw
events, and moved the cursor forward to 789212. All six live summary tables
and the cursor were independently verified. Combined incident maintenance:
**18,895 writes**, still below the 20,000-write cap. Current snapshot totals:
12 visitor IDs, 21 page loads and 8 image views; seven unmeasured one-page
sessions and five sessions with engagement measurements. Only the known
signature was excluded; other unmeasured visits remain unclassified.

The remaining unmeasured sessions include five claiming Mac Chrome/125,
one Linux Chrome/145 and one Mac Chrome/145. None supplied a lifecycle
engagement report. These are browser claims, not device attestations. The
absence of timing/scroll/action reports does not establish an installed
privacy blocker, deliberate concealment, a human or a malicious scrape.
Private Relay's Safari/IP protection is not a demonstrated explanation for
the Chrome fingerprints. Exit/lifecycle delivery can fail, and even a
legitimate single-page reader may not generate onward navigation.

Wayne then requested scored/non-continuing rows in gray, with white rows
first, gray second and pink last. Implemented in the shared query/model/render
ordering before the 25-row cap. Gray applies whenever a row has a measured
score and zero continuation, including scored chapter entries. Existing
unscored chapter activity stays white; unscored/no-onward rows stay pink.
Entries and path provide deterministic order within each color. Score badges
retain their existing colors; a compact legend describes the new row order.

Color/order version: `d1d9d1de-9dd9-4366-8d22-90259cc66046`. Wrangler confirmed
upload/deployment with the explicit analytics config and saved OAuth.
Integration checks covered more than 25 paths so scored/activity entries are
not cut off, direct chapter cases and the unchanged nine read-only statements.
Chromium desktop/touch-mobile checks verified actual rendered gray/pink
colors, sorted groups, no overflow, no script errors and no new page-data
requests for expansion. The color change adds no event writes or requests.
No history rebuild was needed for presentation. The existing admin/no-store
serving inventory is unchanged; no public SSR, Netlify, route or schedule change.

Privacy/lifecycle references:
- https://support.apple.com/en-us/102022
- https://developer.mozilla.org/en-US/docs/Web/API/Navigator/sendBeacon

Dashboard layout update: `94390ef6-8deb-4dfd-b73f-1ad9d5404d9e`.
Entry sources and See on Wall exchanged positions in the left column.
The right column now contains Homepage widget clicks, Images accessed,
Shopping cart funnel and Armature, in that order. Both columns stack cards
at their content height; the image card no longer stretches to the height
of the adjacent column. This uses ordinary responsive CSS, with one column
on mobile and no automatic card reordering.

Local Chromium desktop and touch-mobile checks covered empty, eight-image
and 25-image cards, card order, spacing, viewport fit and script errors.
Existing entry engagement, See on Wall and Armature integration checks passed.
The real-summary preview still uses nine read-only SQL statements; this
layout adds no queries, requests, event writes or scheduled work. The signed-in
production dashboard was not browser-tested; Wrangler confirmed upload,
deployment and the current version using the explicit analytics configuration.

Serving inventory: existing analytics admin routes remain live with
`Cache-Control: no-store`, using the existing owner-only request volume;
this layout adds zero invocations per dashboard open. No Netlify deployment,
public serving change, public SSR route or cache-policy change was introduced.

Layout follow-up: `2a83b91d-d53e-4fd9-bd19-cbb27dc794b4` moves Armature out
of the right column and below both geography cards, beside Core actions and
groups. The two bottom cards stack on mobile. This reduces the empty area
above Visitor geography caused by the taller right column. Local Chromium
checks verified row placement, responsive stacking, spacing and no viewport
overflow with zero, eight and 25 images. Wrangler confirmed upload/deployment
and the current version. No query, D1-write, invocation, route or cache-policy
changes; the serving inventory immediately above remains applicable.
