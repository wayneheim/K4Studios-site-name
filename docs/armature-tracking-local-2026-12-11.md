# Armature tracking and hero treatment - local review

The article hero now has a rounded 2px rule matching the header's measured brown, `rgb(122, 102, 94)`, and a subtle shadow. Desktop and mobile checks confirm matching colors, the complete magazine graphic, and no horizontal overflow.

The homepage and Wild West editorial widgets now distinguish image, Explore-button and Art of the West clicks. The article records its five Mountain Outlaw links separately and records destination paths for onward K4 links, including artwork chapters, essays and site navigation. Same-page anchors, downloads, email links and unrelated external links are excluded. Destination queries/fragments are omitted.

An Armature panel in Analytics V3 shows page views, widget entries, magazine clicks and onward K4 clicks. Details separate widget sources, magazine link positions and destination pages. Counts include repeat clicks and are not unique people or an attributed conversion funnel. Prior processed views are not backfilled; historical click destinations were never collected.

## Review and validation

- Article: `http://localhost:8888/The-Armature-Beneath-the-Legends`.
- Dashboard preview: `http://localhost:8892/#armature`. The fixture is explicitly labeled LOCAL SAMPLE DATA inside the panel and at the top of the page; its Update button is disabled. It does not read or write production analytics.
- Real browser transport tests pass for distinct rapid link positions, Ctrl-clicks, middle-clicks, artwork links, idempotent listener installation and ignored links. They use a local collector, not production.
- Incremental SQLite/D1-adapter tests pass for report totals, date windows, repeat clicks, bot/owner exclusions, escaping, read-only dashboard queries and idempotent updates. Existing collection-control transport, See on Wall and visitor-mix tests pass.
- The analytics Worker compiles locally. No site release or Worker deployment occurred in this pass.

## Activation

Publish the analytics Worker first, using the existing OAuth login and explicit `wrangler.analytics.toml`. Publish the site's three affected static pages afterward: homepage, Wild West and Armature. Purge only their HTML URLs and trailing-slash forms, then verify ordinary public URLs. Use the existing manual Analytics V3 update button to process new rows. No database migration, reset or new schedule is required.

Public page source retains `prerender = true`. The only added network operation is one existing Cloudflare collector POST per eligible tracked click, with no extra pixel or polling. If C such clicks occur per day, the additional Cloudflare collector volume is at most C x 1 = C invocations/day. Added Netlify browsing/transaction invocations: 0/0 per day. Existing admin update/read requests are unchanged. This extends no endpoint or request-time rendering surface.

## Unchanged production SSR inventory

| Lane / route | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId` and lowercase parameter alias | Last release: Data Swapper preview `no-cache`; production perimeter private/no-store/no-cache. Certificate source has no explicit override; authenticated effective policy was not remeasured. | Wayne-only existing lane; no added volume. A complete measured daily budget is unavailable; an earlier partial-day zero observation is not a daily total. |
| `/api/cart/quote` | SSR source `no-store`; ordinary public URL retains its existing 410 perimeter response with its one-hour cache. | Normal checkout uses Cloudflare commerce, so zero expected normal checkout calls to this Netlify endpoint. Direct traffic is unmeasured. No added calls. |

The production inventory of 29 function names/routes/runtimes is untouched. No catch-all SSR route, cache-policy change, Worker deployment, new function, or background schedule was introduced. No Git commit or push was performed.
