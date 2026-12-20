# D1 analytics storage recovery and retention status

Status: Wayne approved the bounded recovery and analytics deployment with
"lets do it". The approved 5,000 June diagnostic logs were removed, the crawl
filter was deployed, and today's derived summaries were corrected. Raw events,
identity/security/commerce records and other reporting days were preserved.
No schema change, Netlify release, or maintenance schedule was installed.

## Findings

The `k4-analytics` database is 499,998,720 bytes, at the Free 500 MB limit.
V3's last processed raw ID is 784333 (event timestamp 2026-12-13 06:37:57
UTC), while raw ingestion reached ID 789014. Failed updates explain stale
dashboard results; the data does not establish duplicate rollup application.
The updater commits each projection batch and its cursor in one D1 batch.

Provider hourly metrics collected at 17:36 UTC reported 54,930 rows written
on December 13 UTC versus 7,657 on December 12 UTC. Per-statement sampled
Insights concentrates today's writes in raw inserts and canonical inserts,
including approximately nine metered writes per raw insert and eight per
new canonical record. These are sampled attribution estimates, not a billing
guarantee or complete statement inventory.

A burst of Linux Chrome/158.0.0.0 requests produced 1,209 page views across
891 IPs, 921 visitor IDs and 942 session IDs. Most events claim the site's
homepage as their referrer, omit browser document/entry attribution, and
enter deep artwork paths. This is separate from storage retention.

## Staged analytics-only crawl filter

The final change rejects only the combined observed exact Linux/Chrome UA,
public gallery/archive/article/landing path, homepage HTTP referrer, and absent browser
entry/document/previous-page attribution. Explicit campaign attribution,
verified bots, the existing activity cookie and commerce events retain the
existing ingestion allowance. It does not deny access to site pages or images.

V3 applies the same recorded signature to pending rows before projection,
preserving commerce events and advancing the raw cursor past excluded rows.
Recorded raw rows do not contain the activity cookie or verified-bot flag;
historical projection can only use their stored attribution, not reconstruct
those ingestion exemptions. A visitor matching all stored crawl attributes
could therefore be excluded. No consumer ASN, country, or Linux user alone
is excluded. No already-processed summary is reset.

Preview against the restored snapshot: 4,681 pending raw rows, 3,147 matching
rows (1,104 page views, 1,020 chapter views, 1,023 qualified chapter views),
143 remaining core events. Pixel rows outside this signature remain ingested;
this filter does not claim to eliminate every crawler write.

Checks passed: actual collector rejects the signature before any DB call;
attribution, activity-cookie, verified-bot and commerce boundaries; V3 cursor
advancement; existing rotating-proxy checks; visitor status including a return
31 days later; entry engagement, Armature and wall-preview SQL/rendering tests.
The client test harnesses now load the collector's actual imported modules.

Worker deployment requires Wayne's authorization for `k4-analytics`, using
saved Wrangler OAuth and `wrangler.analytics.toml`. No Netlify release is needed.

## Backup verification

Private, Git-ignored SQL export:
`local-backups/d1-2026-12-13/k4-analytics.sql` (594,939,870 bytes).

SHA-256:
`513a5d5c0babc0dc3b0de589c4eb0079260720f89b80404e2600d1a111b7c95d`

The SQL was restored into a separate local SQLite database and passed
`PRAGMA integrity_check`. Counts include 350,497 raw events, 107,145 image
diagnostics, 71,200 canonical events and all 26 exported application tables.
The manifest is `local-backups/d1-2026-12-13/verification.json`.

## Proposed retention boundary

The current V3 30-day window starts November 14, 2026 Eastern. Archive
candidates use timestamp `< 2026-11-14 00:00:00 UTC`, conservatively retaining
the extra hours before that Eastern day starts. Daily rollups use day
`< 2026-11-14`. Recompute this boundary for any later maintenance run.

| Table | Old rows in verified backup |
| --- | ---: |
| raw_events | 306,877 |
| canonical_events | 60,057 |
| canonical_events_v2 | 43,794 |
| session_facts_v2 (last_seen_at boundary) | 21,228 |
| image_proxy_fetch_log | 95,307 |
| V3 daily tables combined | 15,690 |

The five detailed tables total 527,263 rows. Even a one-write-per-row floor
exceeds five entire 100,000-write daily allowances. Index changes may increase
the cost; smaller batches do not eliminate it. Measure actual D1 `rows_written`
before scaling a cleanup. No whole-backlog purge is authorized by this document.

## Identity and exclusions

Current V3 uses the event's `visitor_status`, determined from the browser's
durable `k4_vid` cookie/localStorage and its session history. It does not query
old raw rows to identify returning visitors. The cookie lasts one year and is
renewed; localStorage supplies a fallback. Purging archived event rows does not
reset those browser identities. The legacy dashboard has different historical
raw-event logic; do not promise unchanged lifetime classification there.

Preserve `blocked_ips`, `suspected_bots`, visitor identity records (currently
`visitor_facts_v2` has zero rows), checkout alert/idempotency records, runtime
flags, cursor state, overrides, SERP data and the separate commerce database.
Do not reset V3's cursor or rebuild recent rollups during retention. No new
identity table or per-event identity write is needed for current V3 behavior.

## Approved recovery batch

Delete at most 5,000 backed-up image diagnostics, IDs 50001 through 55000,
subject to `created_at < '2026-11-14 00:00:00'`. Use ten batches of at most
500 rows and stop if the measured cleanup write budget would exceed 20,000,
or account daily headroom is insufficient. Inspect the first batch's actual
write multiplier before continuing. This is a one-time management operation,
not a timer, cron, or browsing request.

A local rolled-back trial of those exact 5,000 rows released 587 pages of
4,096 bytes (2,404,352 bytes). Production space recovery must be measured;
the local result is an estimate, not a guarantee. Stop earlier once safe
headroom is restored; preserve today's normal ingestion/update allowance.

This batch was explicitly approved and completed. The remaining 30-day backlog
needs a separately agreed measured write budget. The full 30-day retention
policy is not implemented by this recovery, and recurring cleanup is not
authorized or installed.

## Production results

- Final Worker version: `adf165c4-3f02-46fc-9da9-7bb59b88d419`.
  Wrangler confirmed uploaded/deployed messages and all six existing routes.
  Saved OAuth was used from `cloudflare-worker`, with only the process's
  inherited `CLOUDFLARE_API_TOKEN` cleared and the analytics config explicit.
- Deleted exactly IDs 50001–55000 from `image_proxy_fetch_log`, all dated
  June 2–9, in ten 500-row batches. Actual cleanup: 5,000 D1 writes. Initial
  space recovery: 2,506,752 bytes. No additional historical rows were purged.
- The first filter left crawl traffic on articles and landing pages: 104 of
  the initially displayed 114 visitor IDs shared that fingerprint outside its
  artwork-only path scope. The same signature now covers those content paths;
  consumer ASNs and browser families are still not blocked broadly.
- Today's current projections and 4,876 raw rows through ID 789196 were backed
  up separately to `local-backups/d1-2026-12-13/today-before-repair.json`.
  The actual production updater and SQL rebuilt this snapshot locally.
- A guarded, rollback-capable Wrangler D1 SQL import replaced only December
  13 rows in the six V3 daily summary tables, moving the cursor forward from
  787333 to 789196. There was no cursor reset, raw deletion or whole-history
  rebuild. The existing update lock guarded the operation. A stale-plan test,
  exact replacement checks and preservation of other days passed locally.
- Actual projection repair cost: 509 metered writes plus one lock write =
  **510 writes**. Combined maintenance: **5,510 writes**, below the approved
  20,000-write ceiling. Ordinary ingestion and Wayne's existing admin updates
  are additional D1 activity, not included in this maintenance count.
- Wrangler import completed successfully but emitted progress text before its
  JSON output. The initial parser reported failure after the commit. No import
  was retried: all six live summary tables and cursor were compared with the
  saved plan, and actual metering was recovered from the import's debug
  metadata without printing credentials or signed URLs.
- Verified saved totals through 18:02:54 UTC / 1:02:54 p.m. Eastern:
  **24 distinct visitor IDs, 24 sessions, 25 page views, 13 image views**.
  These are filtered IDs/visits, not confirmed human identities. December 11
  and 12 metrics remained unchanged. One later raw row was pending at final
  verification; new ingestion continues normally.
- Final verification found **4,877 raw events from today still stored**, zero
  persisted artwork/article/landing test events, zero remaining rows in the
  approved deleted range, no update lock, and database size **497,639,424
  bytes**. Storage headroom is about **2.36 MB**, an interim recovery rather
  than a completed retention solution.
- Provider's final rolling 24-hour analytics metric: 63,393 rows written and
  2,985,138 rows read. This is a rolling window, not an exact UTC-day billing
  total. Other account databases reported zero rolling-24-hour writes at
  preflight.

No saved event from today was removed by cleanup. Events that failed to
persist while storage was exhausted may be missing; existing saved records
and this backup cannot prove or restore such unsaved activity.

## Serving inventory for the affected Worker

Public HTML SSR routes added or changed: none. Existing public collector/pixel
routes retain their policies; the signature is dropped before writes and does
not block page/image delivery. Netlify serving was not built or deployed.

Admin lane: existing authenticated `/__k4stats*` server-rendered tools and
dynamic endpoints; existing cache policy `no-store, no-cache,
must-revalidate` on V3 reports. Added recurring invocations/day: **0** on
Cloudflare and **0** on Netlify. No polling or cron was added. A complete
daily admin-request baseline was not measured in this incident; no invented
baseline is substituted for the standing Wayne-only admin exception.

No public serving change is proposed here. Netlify browsing invocations added:
zero. Existing Cloudflare analytics endpoints remain in place. No SSR route,
cache policy, public page or admin data freshness changes are part of this plan.

Provider references:
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/d1/platform/limits/
- https://developers.cloudflare.com/d1/observability/metrics-analytics/

## Follow-up: Wayne's 75%-of-unused-write proposal

Wayne asked to use about 75% of normally unused writes for further cleanup.
The measured normal analytics days December 11/12 were 8,391 and 7,657
writes (mean 8,024). This two-day sample is provisional, not a long-term
account-wide average. Its illustrative rule gives a 68,982-write/day cleanup
ceiling and 22,994 additional writes of safety reserve beyond expected usage.

Today's already elevated usage required a lower live allowance. All three
databases were checked: analytics reported 63,438 rolling-24-hour writes at
the next batch start and commerce live/sandbox reported zero. Using rolling
24 hours as a conservative proxy, counting known maintenance immediately,
and preserving the 22,994 reserve allowed another 13,000 old diagnostic rows
while staying below the previously approved 20,000 total maintenance writes.

The original SQL export checksum was reverified. A fresh SQLite restore with
normal rollback journaling passed integrity checks and confirmed all 13,000
rows in the next range. The earlier mutable local trial copy is marked as
unsuitable for complete-row verification; the SQL backup itself was unchanged.

Completed another 28 bounded batches covering `image_proxy_fetch_log` IDs
55001–68000, dated June 9–22. Batches became smaller near the reserve boundary.
Actual additional cost: 13,000 rows deleted and 13,000 metered writes.
Combined: **18,000 old logs deleted; 18,510 maintenance writes** including
the earlier 510-write summary repair. No visitor event or security record
was deleted by this follow-up.

Final database size: **491,270,144 bytes**, approximately **8.73 MB free**.
All IDs 50001–68000 are absent. Today's 4,884 raw events remain stored;
saved totals remain 25 page views and 13 image views. Security counts remain
74 blocked-IP records and 493 watch records.

The provider rolling-24-hour display still showed 63,482 writes immediately
after the new 13,000 deletions, demonstrating lag relative to measured batch
metadata. Cleanup reservations must include known writes independently; the
display must not be treated as fresh unused quota. The one-time execution
persisted each batch's actual metadata and used the larger of reported usage
and starting usage plus its own measured writes.

No recurring work was built or deployed. The approval-stage Function Impact
Statement for hourly archival/retention is
`docs/analytics-retention-function-impact-2026-12-13.md`; it incorporates the
adaptive 75% rule, a larger historical sample, live quota access, preservation
rules, private archives, operation limits, and failure behavior.

The later page-depth investigation found eight chapter-only counted sessions
from the same crawl signature whose page-view events had mostly been excluded.
The previous-page exemption was corrected and only today's derived summaries
were repaired again, costing 221 additional writes. Updated maintenance total:
**18,731 writes**. Verified saved totals after this correction: 18 visitor IDs,
27 page loads, 6 image views; zero counted sessions without a page load. Raw
events and cursor position were preserved. Details and deployment version are
in `docs/analytics-geography-page-depth-2026-12-13.md`.

A final public-path consistency correction removed eight remaining known-
signature video entries from today's derived totals, costing 164 writes.
Updated incident maintenance total is **18,895 writes**. Raw records remain
intact. The following gray-row/order presentation change adds zero writes.
