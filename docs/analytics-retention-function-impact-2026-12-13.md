# Automatic analytics retention — Function Impact Statement and release

## December 23 trial and rollback

Wayne approved the end-of-day trial. The analytics Worker uses one trigger,
`58 * * * *`, because the account was already using its five Free cron slots.
That moves the regular runs to minute 58 and keeps the total at **23 regular
runs + 1 final run = 24 Cloudflare maintenance invocations/day** before retries.
There are zero automatic retries and zero added Netlify, public browsing, or
transaction invocations. The final run is at 23:58 UTC (6:58 p.m. Eastern in
winter, 7:58 p.m. in summer).

Wrangler uploaded the Worker and deployed `58 * * * *` on December 23 at
20:56 UTC. Deployment status confirmed **100%** on version
`ae9141f5-2aa9-4cfa-af04-14ca8d9cd22f`. Wrangler's dry run and the local
retention integration tests passed. The first production 23:58 UTC run was
still pending at release verification.

The final run can recheck a budget pause that would otherwise last until
midnight. It fetches current Cloudflare account analytics using the existing
scoped credential, retains all of today's D1 cleanup reservations on top of
reported usage, and sets aside another 5,000 writes for reporting lag and live
traffic. It can budget up to 95% of the estimated remainder, with a 3,000-write
limit and at most 250 candidate rows. The 5,000-write buffer is an operating
margin. Analytics and concurrent account activity can still diverge from the
estimate. The existing D1 read, Worker and R2 guards still apply, and private
archive read-back and exact-snapshot checks precede deletion. The final lease
expires at 23:59:45 UTC and the SQL deletion also requires the original UTC
date. An archived batch left pending at the deadline goes through the existing
recovery path. Manual cleanup uses the regular policy.

The maintenance operation requires fresh account usage, so a build-time file
cannot supply its decision. The final check makes up to two provider usage
queries with no cached fallback, one archive upload and one verification read.
Missing or insufficient usage, a protected pause, or expired time leaves
remaining rows for later checks. Successful deletions take effect immediately
without a site publish. Public freshness and cache policies are unaffected.

For the first scheduled run, check Cloudflare's **Past Cron Events** and the
`analytics-retention-final` Worker log for the status and `deleted` count.
Compare the count with K4 Stats' cleanup ledger and check for D1 quota errors
or Worker CPU failures. A zero count can mean the run lacked headroom or found
no eligible records in the scanned batch.

### Rollback procedure

The previous live Worker version was `29df944d-d294-4689-a041-4095fa210c2a`.
To restore both the previous Worker behavior and its top-of-hour schedule,
reverse this trial's changes in `wrangler.analytics.toml`,
`src/analytics/worker.js`, `src/analytics/retention.js`,
`src/analytics/retention-usage.js`, and `src/analytics/v3/renderer.js` under
`cloudflare-worker`. Restore the trial-only test changes in
`scripts/test-analytics-retention.mjs` there as well. The pre-trial source is
commit `051b81a3b60df7e9ea282f2285dc337df67e5a9b`. Preserve any later edits in
those files. The restored cron entry is `crons = ["0 * * * *"]`.

From `cloudflare-worker` in PowerShell, deploy the restored source with the
saved Wrangler OAuth login and verify the uploaded/deployed messages, active
version and `0 * * * *` schedule:

```powershell
$env:CLOUDFLARE_API_TOKEN = $null
..\node_modules\.bin\wrangler.cmd deploy --config wrangler.analytics.toml
..\node_modules\.bin\wrangler.cmd deployments status --config wrangler.analytics.toml
```

There is no database migration to reverse. Preserve the ledger, cleanup
cursor, pending archive and private R2 objects. Rolling back the Worker leaves
already-deleted rows in their verified archives. Use the separate D1 recovery
procedure if those records must be restored.

### December 23 serving inventory

| Existing lane | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Netlify live admin SSR: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId`, `/admin/print/certificate/:certificateid` | Data Swapper uses `no-cache`. Earlier perimeter checks also observed `private, no-store`. The certificate source has no explicit cache override. | One Wayne-only lane with zero added calls. Complete measured daily volume is unavailable. |
| Netlify transaction SSR: `/api/cart/quote` | Source `no-store`. Earlier perimeter checks observed a 410 with a one-hour cache. | Zero expected from normal checkout, which uses Cloudflare commerce. Direct requests are unmeasured. |
| Cloudflare K4 Stats live admin | `no-store, no-cache, must-revalidate`, TTL zero, with `Vary: Authorization`. | Owner visits and manual requests. Zero added calls and no complete measured daily volume. |
| Cloudflare analytics maintenance | No response cache. Each full run fetches account usage. | **24/day** before retries, with zero automatic retries. |

Status: Wayne approved proceeding on December 13, conditional on protecting
usage and avoiding new costs. Implementation is complete. Wayne saved the
dedicated runtime usage secret and deployed version
`98b04103-dff4-4306-8d3d-d1d9074d4bb9` at 20:57:59 UTC; secret presence and
100% activation were verified without reading the secret value. Wayne then
ran the signed-in cleanup action and supplied a screenshot confirming
`Daily traffic reserve / cleanup budget reached`. This response requires a
successful runtime usage query and baseline/budget validation before the
guard returns. Archive attempts remained zero, so the new secret's live
permissions and today's no-additional-deletion guard are verified. Actual
archive/deletion and production CPU remain unverified until a future hourly
run has available budget; do not bypass the guard to test those today. The
approved proposal is preserved below; this implementation section supersedes
its illustrative baseline, batch size, and enablement status.

Initial code/schedule release: **`55cb2b2d-e5b6-4a6e-912e-4ae03b2882f8`**. Wrangler confirmed
upload, deployment, the unchanged analytics routes, and `0 * * * *` schedule.
The initial upload activated code version `27da737e-df7e-43aa-98a8-be319cc3f5b6`
but schedule creation failed with Cloudflare 10072 (five Free cron slots full).
No plan upgrade was made. A metadata audit found the old `k4-image-proxy`
`0 6 * * *` SERP timer still attached even though local config explicitly
marks it DISABLED and deployed handler metadata contains only `fetch`, with
no `scheduled` handler. Its configuration was backed up locally, that one
nonfunctional timer was removed through the schedule API, and the analytics
deployment then succeeded. No image-proxy code, routes or cache settings were
deployed/changed. Commerce live/sandbox, Expedition refresh and image-cloud
processing timers were preserved. Scheduled account delta: **24 new cleanup
runs − 1 obsolete daily timer = 23 net scheduled attempts/day**, still five
cron slots; zero Netlify invocations. Missing usage secret still means no
cleanup API, D1 or R2 work at the hourly trigger.

## Implemented limits and verification

Follow-up requested after the live guard check: budget stops now save a
`defer_until` timestamp. While it is in the future, scheduled/manual runs read
only the one maintenance-state row and return before account usage queries,
archive operations or writes. The hourly trigger remains **24/day**; it is not
described as disabled. Daily write/read stops wait for midnight UTC (7 p.m.
Eastern on December 13); hourly pacing stops wait for the next hour. Saving
a pause requires two counted bookkeeping writes once, when there is enough
hard allowance and maintenance-ceiling room; if that room is unavailable it
does not attempt the write. Admin page opens still read current live status
and account usage, but disable the cleanup button and show the full-check retry
time during a saved pause. No polling was introduced.

Today's verified pause was saved through `2026-12-14T00:00:00.000Z`. The
pause-field migration cost one measured write, saving the pause one, and the
ledger adjustment one: **3 new setup writes**, with today's maintenance
total **18,907**. No additional historical rows were deleted. Unit integration
checks verify that a second deferred call performs exactly one D1 read and
zero provider queries/writes, and that an expired marker allows verification
again. Desktop/mobile browser checks verified brown header/storage accents,
disabled paused controls, current layout, no overflow or script errors.
The panel and storage progress indicator now use the requested brown palette.
Brown/backoff release: **`29df944d-d294-4689-a041-4095fa210c2a`**. Wrangler
confirmed upload, unchanged analytics routes and hourly schedule, and deployment.
The dashboard credential update had normalized route/service metadata; Wrangler
reported that format difference, then succeeded with status zero. No image
proxy or Netlify deployment was performed. The existing live-admin no-store
policy and public serving inventory above remain unchanged.

- Hourly schedule: `0 * * * *`, **1 × 24 = 24 Cloudflare runs/day**,
  **zero Netlify calls**. No queue, recursive fetch, automatic retry or browser
  interval. A failed run waits until the next hour/manual action.
- Free plan was previously confirmed by Wayne in
  `docs/cloudflare-usage-headroom-2026-12-09.json`. No plan upgrade was made.
  Current provider docs specify only **10 ms CPU / 50 subrequests** on Free,
  including cron. The implementation therefore uses **one batch, at most 250
  rows per invocation**, reduced further by the live write budget, instead of
  six 500-row batches. Cloudflare CPU termination can leave a pending archive;
  the next run safely resumes it. Actual production CPU must be checked after
  the scoped token is installed; passing local tests is not a CPU-limit proof.
- New 14-complete-UTC-day account baseline (November 29–December 12):
  **314,616 writes / 14 = 22,472.57**, rounded up to **22,473/day**.
  Includes high-usage days and all account databases; no incident exclusions.
  Older unrecorded maintenance remains in the sample conservatively. Future
  recorded maintenance reservations are subtracted from their respective days.
  Current ceiling: `floor((100000−22473)×.75) = 58,145 writes/day`;
  extra reserve: `ceil((100000−22473)×.25) = 19,382 writes`.
  This replaces the earlier two-day 68,982 illustration, not a new allowance
  in addition to it. The ceiling is paced by UTC hour and capped at 3,000
  reserved writes/invocation; all of today's maintenance reservations are
  added to reported account usage to protect against reporting lag.
- Preflight at 20:44 UTC: **76,289 account writes**, **3,752,049 account reads**,
  **26,817 Worker requests**, **zero available cleanup writes today**. Normal
  traffic remains able to use its remainder; maintenance does not consume it.
- Retention read ceiling: 250,000/day, with 4,096 conservative bookkeeping
  reads/run and a 5,000-read reservation before a candidate batch. Account
  guard also leaves one million reads unused. Every mutation requires complete
  D1 metering. A measured cost above reservation permanently pauses work for
  operator review. Tiny read-only preflight/status lookups still occur when
  deletion is paused; they do not scan history.
- R2 Standard private bucket: `k4-analytics-private-archive`, development
  public access verified disabled; lifecycle `analytics-retention-90-days`
  expires `retention/` objects after 90 days. No public/custom domain added.
  No existing local backup is expired. Account Standard storage monthly
  daily high-water at preflight: **2,845,860,191 bytes**; monthly operations:
  **100,715 Class A / 645,458 Class B**, including conservative classification
  of unknown operation types. Archive creation/lifecycle configuration used
  the existing saved OAuth locally, without publishing credentials.
- Additional R2 safeguards: stop at **8 GB** account monthly daily high-water,
  **800,000 Class A** or **8,000,000 Class B** monthly operations, each below
  included Standard allowances; count today's reserved archive operations
  and bytes on top of provider reporting. At most **4 MiB/day** archived,
  **1 MiB compressed/object**, **144 attempts/day** across cron/manual actions.
  The hourly path can attempt only 24 archive batches/day (24 PUTs and 24
  verification GETs); manual requests share the same caps. Storage/history
  unavailable, truncated, over threshold, or lacking a complete baseline means
  no archive/deletion. These guards cannot control unrelated concurrent account
  activity; do not represent an account-wide cost guarantee.
- Bounded primary-key walks use saved progress, without new history indexes.
  A 250-row candidate scan never counts or sorts the full history. Session
  expiry checks last activity. Raw rows must be at/below the current V3 cursor,
  including during resume; current 30 Eastern calendar days are preserved.
  Each archive stores schema and original values, is read back with SHA-256
  verification, and deletes only records still matching every archived value.
  Identity upserts and deletes share an atomic D1 batch and fenced lease.
  IP/visitor identity tuples are retained indefinitely in a compact separate
  table; existing visitor facts, fraud tables, settings, cursors, SERP and
  checkout/commerce records are not retention targets.
- Migration cost **8 writes**, ledger adjustment **1 write**, total new setup
  **9 D1 writes**. Today's durable maintenance seed is **18,904**, including
  the prior 18,895 incident writes. No additional old rows were purged during
  this implementation. Latest storage after migration: **491,290,624 bytes**,
  about **8.71 MB free**. Never describe the seed as a new 58,145 allowance.
- Original backlog math (eight days) no longer applies to this smaller free
  CPU batch. Even 24 fully eligible 250-row runs = **6,000 rows/day**; 509,263
  detailed rows would take **at least 85 days**, with empty-table checks,
  quotas, identity/index costs and failures extending that. The job is bounded
  capacity protection, not an immediate full 30-day purge.

## Activation and admin behavior

The Worker needs a NEW account-scoped **Account Analytics: Read** token in
`RETENTION_USAGE_TOKEN`. No suitable secret existed when implementation
started. Do not reuse image/WAF, Netlify production or page-purge tokens, and
never deploy saved personal Wrangler OAuth. Install the new scoped credential
in Cloudflare → Workers & Pages → k4-analytics → Settings → Variables and
Secrets, or use the interactive Wrangler command below. Keep the value out of
chat, code and logs; choose an expiry and rotate it before then. Expiry or
revocation pauses cleanup rather than bypassing the quota check.

```powershell
# From cloudflare-worker; saved Wrangler OAuth remains the deployment login.
$env:CLOUDFLARE_API_TOKEN = $null
..\node_modules\.bin\wrangler.cmd secret put RETENTION_USAGE_TOKEN --config wrangler.analytics.toml
```

The existing live stats page adds an expandable Database cleanup panel, live
storage/90% warning, last success, next hourly check and reserved budget. It
does not poll. The authenticated same-origin JSON POST
`/__k4stats-v3/retention` runs one batch with the same lock and caps; no public
endpoint is exposed. Missing configuration disables the button and scheduled
work performs no D1 queries, writes or R2 operations. A configured but exhausted
budget performs only bounded read-only preflight. Stats adds two/three compact
status queries to the existing nine core queries, plus one read-only Cloudflare
usage API query when configured; never a raw-history scan. Failures show a
paused/stale status rather than reporting successful cleanup.

Validation: real SQLite integration tests cover Eastern/DST boundaries,
complete account baseline, lag accounting, read/write/archive caps, preserved
identities and active sessions/cursors, indexed exact-value deletion, corrupt
and interrupted archives, missing uploads, crash resume, lease concurrency,
admin authentication/CSRF and no-store responses. The production-shaped
read-only usage query was verified live with local saved OAuth; it correctly
returned zero additional writes today. Chromium desktop/touch-mobile previews
verified status, disabled setup, explicit manual action, no cleanup request on
open/expand, no overflow or script errors. Authenticated production HTML and
actual production deletion/CPU are not verified until the runtime secret is
installed. Wrangler dry-run compilation passed.

Serving inventory: **no public SSR/Netlify route or public cache change**;
existing admin lane stays live, `Cache-Control: no-store, no-cache,
must-revalidate`, `Pragma: no-cache`, `Expires: 0`, `Vary: Authorization`, TTL
zero, no stale serving. Existing owner-only admin daily volume has no measured
baseline; do not invent one. Added scheduled work is separately **24/day
Cloudflare**, zero Netlify; manual button presses add their explicit Cloudflare
admin requests. No price-publication or Expedition freshness change.

## Approved proposal (historical, before implementation refinements)

## Goal and limits

The initial incident recovery left the database at 497,639,424 bytes, about
2.36 MB below its storage limit. After Wayne's further-budget instruction,
another 13,000 logs were removed. Current verified size is 491,270,144 bytes,
about 8.73 MB free; total old diagnostics removed is 18,000. The historical
backlog remains. There is no requirement to wait until
tomorrow: the earlier stop was the approved batch boundary, not exhaustion
of the daily write allowance.

Wayne proposed spending about 75% of normally unused writes, rather than the
initial fixed 20,000/day proposal. Recommended design: hourly, bounded archival and deletion of analytics detail
outside the current 30-Eastern-calendar-day dashboard window. Keep a storage
bar, last successful cleanup, next scheduled check, archive status and daily
cleanup usage on Stats. Warn at 450,000,000 bytes (90% of the nominal limit).
Retention runs gradually whenever eligible old detail exists; it does not
wait for a full database. A threshold alone would allow old detail to remain
indefinitely below that threshold and would not enforce 30-day retention.

The initial backlog needs multiple capped days. This is not an instant purge
or a guarantee that storage cannot fill during an unexpected ingestion burst.

## Affected routes, files and resources

- Existing authenticated `GET /__k4stats-v3` (live status display) and existing
  update handler for an explicit "Run cleanup now" admin action, sharing the
  same caps and lock as scheduled cleanup. No public cleanup endpoint.
- `cloudflare-worker/src/analytics/worker.js`, V3 route/renderer, a dedicated
  retention module and tests, and explicit `wrangler.analytics.toml` settings.
- A small D1 maintenance-state/UTC-day-budget table, created only after
  approval; no indexes added to the large event tables.
- A dedicated private Standard-class R2 archive bucket and Worker binding.
  It must not be publicly accessible or mixed into public image delivery.
- Hourly Cloudflare cron `0 * * * *`; no Netlify function or schedule.

## Why this is live work

Current database size, new eligible rows and consumed write budget change
after a site build. A physical HTML/JSON file cannot measure these values,
archive newly aged-out rows or delete them. Stats remains in the standing
live-admin exception; public pages retain their serving behavior.

Use the D1 response's `meta.size_after` from a small live query, not a
full-history COUNT or a Cloudflare management API call with a production token.

## Cache and freshness

- Existing authenticated admin HTML/status/action responses:
  `Cache-Control: no-store, no-cache, must-revalidate`, `Pragma: no-cache`,
  `Expires: 0`, `Vary: Authorization`; TTL zero, no shared/stale serving.
- No public page/data cache-policy changes.
- Opening Stats reads current live status. The open page shows the time of
  that reading and updates on reload or a manual action; it does not poll.
- Scheduled cleanup attempts occur hourly, including when Stats is closed.
  Normal detection delay is up to one hour; failures or exhausted daily
  budget can delay cleanup further. No freshness promise hides those states.
- Failure shows an error/last-success time. Archive failure, mismatched
  verification, unavailable budget or a conflicting lock means no deletion.
- This job does not change how visitor events are collected or how Stats
  rollups are refreshed. New dashboard totals still require the normal update.

## Expected invocations and other meters

| Platform / kind | Daily additions before retries |
| --- | --- |
| Netlify public browsing | 0 |
| Netlify transaction/admin/background | 0 |
| Cloudflare public browsing | 0 new requests; current collection remains |
| Cloudflare transactional commerce | 0 |
| Cloudflare scheduled maintenance | 1/hour × 24 hours = 24 scheduled invocations/day |
| Cloudflare explicit admin cleanup | N manual button presses = N invocations/day |

Do not introduce immediate retry loops or follow-up HTTP/queue invocations.
Normal failures wait for the next scheduled/manual attempt. All executions
share the persisted UTC-day budget; duplicate/late attempts cannot bypass it.

D1 maintenance ceiling: **75% of normally unused metered writes per UTC day**,
including deletions, indexes and maintenance bookkeeping. This is a spending
ceiling, not a target to exhaust when there are no eligible old rows.

Two complete analytics-only baseline days already measured:
December 11: 8,391 writes; December 12: 7,657; mean: 8,024/day. Thus the
provisional illustrative ceiling is `floor((100000 - 8024) × .75) = 68982`
maintenance writes/day, leaving 8,024 expected ordinary writes and 22,994
writes of extra reserve. Two days do not establish a long-term account-wide
average. Before enabling the adaptive job, obtain 7–14 completed UTC days
across all account databases, subtract recorded maintenance, and explicitly
identify incident exclusions. Show the sample and resulting budget in Stats.

Let `L` be the account daily allowance, `A` the measured normal-day mean,
`B=floor(max(0,L-A)×.75)`, and `S=ceil(max(0,L-A)×.25)`.
Additional cleanup permission is at most
`max(0,min(B-maintenanceSpentToday,L-accountWritesSoFarToday-S))`.
All scheduled/manual attempts share the ledger and recheck this limit before
each batch. Stop early when useful retention is complete. Pace work across
checks rather than spending an entire day ceiling immediately after reset.
Provider usage was observed to lag a known 13,000-write cleanup. Account
reservations must therefore conservatively include the persisted outstanding
maintenance ledger until provider reporting is reconciled; a low displayed
counter is not permission to spend the same allowance twice.

Preflight before that follow-up cleanup (rolling 24 hours, conservative proxy rather than exact UTC
day billing): analytics 63,429 writes; commerce live/sandbox zero each.
The illustrative live guard leaves `100000-63429-22994 = 13577` additional
writes now. Already completed maintenance is 5,510 writes. This proposal
does not authorize spending a fresh 68,982 writes on top of today's usage.

Live account usage needs approved read-only Cloudflare Analytics access in
the deployed Worker. Do not ship personal Wrangler OAuth credentials or read
Netlify production tokens. Provision a dedicated scoped read-only runtime
credential through normal configuration if no suitable service integration
exists. If that access, current usage or its freshness cannot be verified,
automatic deletion stays disabled; do not substitute guessed live usage.
Provider lag and future traffic spikes mean this policy cannot guarantee
that unexpected ordinary traffic never reaches the account limit.

The first successful 5,000-log deletion measured one write per row, but that
does not establish every table's multiplier. Reserve conservative headroom
before each batch; measure and calibrate before expanding a table's batch.
Initialize today's maintenance ledger with the already measured 5,510 writes.
After Wayne's follow-up instruction, another capped 13,000-write cleanup was
completed, followed by a 221-write filter-consistency correction; initialize
with the updated **18,895 maintenance writes** after the further 164-write
public-path correction, not 5,510, 18,510 or 18,731. Row color/order changes
add no maintenance writes.
Ordinary analytics, rollup and commerce writes use the separate remainder of the
account allowance and are not misreported as covered by this cap.

Read scope: at most 500 candidate rows per batch, at most six batches per
hourly run (24 × 6 × 500 = 72,000 candidate rows/day before the write cap).
Use existing date/primary-key indexes and saved progress; reject a plan that
would repeatedly scan whole tables. Measure query plans and returned read
metadata in implementation. Maintain a separate 250,000-read/day retention
ceiling including selection, verification and bookkeeping, with conservative
reservations and a stop on unknown/expensive query plans.

R2 ceiling: 144 archive batches/day shared by scheduled and manual runs;
up to 144 successful PUTs (Class A) plus 144 read-back GET verifications
(Class B), excluding unsuccessful provider attempts. Each archive object is
capped at 1 MiB compressed, so at most 144 MiB/day of new archive payload.
No bucket listing on each check, no multipart transfer, no complete-database
export each hour. Set private archive expiration to 90 days using R2 lifecycle;
provider expiration is asynchronous and not an extra Worker cron. The
existing local full backup is not expired or removed. Report actual archive
bytes and operation counts; do not claim this fits unused account free tiers.

## Retention safety

Select only rows outside the current full 30-day reporting window. For raw
events, also require their IDs to be at/below the V3 processing cursor. A
stalled cursor must preserve unprocessed data and raise a warning.

Archive a complete selected batch with schema/table, cutoff, IDs, count,
checksum and original values. Read back and verify it before deleting those
exact IDs. Archive and delete are coordinated with a resumable manifest and
one shared maintenance lock; an interrupted run must not duplicate deletes
or spend a fresh untracked budget on retries. Never write a complete archive
copy into D1 as an intermediate step.

Scope: old raw/canonical analytics, obsolete session detail, image-proxy
diagnostics and old daily rollups. Preserve visitor identity records,
`blocked_ips`, `suspected_bots`, checkout/idempotency records, settings,
overrides, active sessions, processing cursors, SERP records and the separate
commerce database. Current V3 browser new/returning classification remains
intact. Do not reset/rebuild the dashboard cursor during retention.

## Static/manual alternative

Continue the already proven private backup plus one-time Wrangler batches.
This adds zero scheduled invocations and remains a valid choice. It requires
Wayne/operator attention and cannot protect capacity when nobody runs it.
A timer only in an open Stats tab has the same gap when the browser is closed.
The hourly plan is proposed for unattended protection with a stated budget.

## Backlog and serving inventory

At least 509,263 old detailed rows remain after both recovery batches, plus
old rollup rows. Even at one write per row and no other maintenance overhead,
509,263 ÷ 68,982 = 7.38, requiring **at least eight full-budget days** for the
entire detailed backlog at the illustrative average-based cap. Today's
reduced allowance and index/read/archive limits can
extend this. Space starts being recovered incrementally; implementation must
prioritize the verified high-value space recovery and measure progress.

No public SSR routes are added or changed. Existing live admin routes remain
one lane, with the zero-TTL policy above; added scheduled work is the separate
24/day Cloudflare lane, never blended with Netlify. A measured daily baseline
for existing admin requests is not available from this incident and must not
be invented. New retention counters will report their own exact runs, reads,
writes, archive operations and failure/backoff state.

Approval is required before implementation under `AGENTS.md`, item 6:
"Any scheduled / cron / interval work." Approval should explicitly cover the
hourly schedule, adaptive budget/state schema, approved read-only account-usage
configuration, private archive bucket and 90-day archive
lifecycle, bounded deletion scope, Worker deployment and initial capped run.

Provider references:
- https://developers.cloudflare.com/d1/worker-api/return-object/
- https://developers.cloudflare.com/workers/configuration/cron-triggers/
- https://developers.cloudflare.com/r2/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/r2/api/workers/workers-api-reference/
