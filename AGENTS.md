# Wrangler deployment instructions

For the K4 analytics worker, use the existing Wrangler OAuth login. The inherited
`CLOUDFLARE_API_TOKEN` failed with Cloudflare authentication error 10000; do not
use it for this deployment or ask Wayne to replace it before trying the saved login.

Run from `C:\Users\Wayne\Documents\GitHub\K4-Studios\cloudflare-worker` in PowerShell:

```powershell
$env:CLOUDFLARE_API_TOKEN = $null
..\node_modules\.bin\wrangler.cmd deploy --config wrangler.analytics.toml
```

Clearing the variable applies only to the command's process environment. Do not
delete or edit saved credentials, user/system environment variables, or `.env`
files. Never print tokens or OAuth credentials.

Use `wrangler.analytics.toml` explicitly: the default `wrangler.toml` deploys the
image proxy, which is a different worker. Analytics-worker deployment is separate
from Netlify deployment and requires authorization for that worker.

Confirm success from Wrangler's uploaded/deployed messages and current version ID.
PowerShell may report a nonzero command status when redirected warning output is
present even though deployment succeeded; inspect the result before retrying.

## Serverless budget — STOP AND ASK before you burn functions

Public browsing costs zero Netlify function invocations. That is the default
architecture of this site, not a preference. Static HTML / static data files,
served from the CDN, are how public pages are built unless Wayne has approved
an exception in advance for that specific route.

### Stop-and-ask gate

Do NOT implement, and do NOT deploy, any of the following without Wayne's
explicit approval obtained BEFORE the build, supported by a Function Impact
Statement (below):

1. A new SSR / server-rendered route, or converting a static route to SSR,
   for any publicly browsable page (galleries, collections, product/artwork
   pages, Expeditions, landing pages, 404/unmatched-URL handling).
2. `Cache-Control: no-store`, `no-cache`, or a cache TTL under 24 hours on
   any public route or public data file.
3. Fetching an external API (e.g. SmugMug) at request time to render a
   public page, instead of at build time or via an approved refresh design.
4. A public loader/client that calls a Netlify/Astro function BEFORE (or
   instead of) reading an existing static file (e.g. pricing, series,
   gallery, or Engrained data).
5. A new Netlify function, Astro system endpoint, or direct function call
   reachable from public browsing.
6. Any scheduled / cron / interval work. The statement must do the daily
   math out loud (interval × 24h = executions/day, before retries) and name
   the meter it runs against — Netlify and Cloudflare are reported
   separately, never blended.
7. A dynamic render for a transactional surface (order confirmation, cart
   quotes, admin routes) that is new or expanding — these are allowed only
   as named, budgeted exceptions, never by copying a browsing pattern.

An existing offender is not a precedent. Do not copy an existing SSR,
no-store, short-TTL, or function-first pattern to a new route on the grounds
that it already exists somewhere in the repo.

### Function Impact Statement (required before approval)

For each gated item, report before building:

- Route / file / endpoint affected
- Why it cannot be static (specific reason, not "needs to be dynamic")
- Cache policy proposed, in full (TTL, stale behavior, failure behavior)
- Expected invocations/day, with the arithmetic shown, split by platform
  (Netlify vs Cloudflare) and by kind (browsing vs transaction)
- Freshness consequence, end to end: how stale can a visitor's copy be,
  and what has to happen for new content to appear
- The static alternative that was considered, and why it was rejected

No statement, no approval, no build. If Wayne has not seen the statement,
the answer is no by default.

### Honest vocabulary in every report

- "Static" means a physical HTML/data file generated at build time and
  served with zero function invocations. Nothing else may be called static.
- SSR behind a cache must be reported as "SSR, cache: <policy>" with the
  TTL stated — never as static, never as "converted."
- Every build/deploy report that touches serving includes a closing
  inventory: every route still on SSR after the change, its cache policy,
  and its expected invocations/day.

### Standing specifics (learned the expensive way)

- Merchant `-sketch` pages were SSR + `no-store` + thousands of routes +
  a search engine re-crawling the catalog: ~4,663 of 5,798 sampled SSR
  calls on 2026-11-29. This combination is banned for public routes.
- Public pricing data lives in the static `/pricingConfig.json`; a public
  loader reads static data first. (2026-11-30: the function-first loader
  spent an invocation returning empty pricing, then fell back to the
  static file that had all four series.)
- Expeditions' SmugMug freshness is a REQUIREMENT, not a trade-off to
  remove silently: new SmugMug images must appear without a site publish.
  Any design that reintroduces a rebuild/publish step for Expedition
  freshness is an interim limitation and must be labelled as such in the
  report, never presented as completion.

### Admin lane — standing budgeted exception (Wayne ruling)

Admin tools are live-data tools by definition and are a standing budgeted
exception. Do not static-ify their data. Pre-rendered shells are fine; on open,
every admin tool must load current live data, and save/write endpoints stay
dynamic. Data Swapper (dataset-prefilled) and certificate generation are
approved to touch live data; no further per-route justification is needed.

In the closing inventory, list admin routes as one lane with a single measured
daily budget, not as individual exceptions. Functionality of an admin tool
outranks invocation savings, every time. Admin volume is Wayne-only and
negligible next to public browsing.

### Cloudflare credentials — Wayne ruling

Do not read `CF_API_TOKEN` from Netlify's production environment, in memory
or otherwise, for the Expedition cache exception. Wayne will configure that
exception manually. If a token route is subsequently authorized, use only a
new, scoped, short-lived token provided for that purpose, never the existing
production token. Do not work around missing Wrangler cache-rule permission.

### Public-page cache purge access — Wayne ruling (2026-12-10)

Wayne provided a dedicated Cloudflare cache-purge token and authorized retaining
it for future page purges. It is protected by Windows DPAPI for this Windows user
in the Git-ignored `.netlify/cloudflare-cache-purge-token.dpapi` file. Wayne did
not set an expiration. Never print, commit, deploy, or copy this credential into
application code or environment files. The original plaintext import was removed.

For an authorized release or page-cache correction, write only the affected
public page URLs (one per line) to a local file, then run:

```powershell
npm run purge:pages -- -UrlListFile tmp/changed-public-pages.txt
```

The command purges only the listed URLs, in batches of 30, without changing
Wrangler login, environment variables, cache policy, Workers, or site content.
Include trailing-slash variants when applicable. Verify the ordinary public
URLs afterward; a cache-bypass query alone does not complete a release. Do not
purge all site content or images as a workaround for stale page HTML.

If the token is revoked or rotated, import a new dedicated token from an ignored
local file with `-ImportTokenFile tmp/cloudflare-purge-token.txt`; the command
encrypts it and removes the plaintext import. This page-purge permission does
not authorize cache-rule changes or alter the Expedition credential ruling above.
Windows DPAPI may be unavailable inside the execution sandbox even when the file
exists. Use the approved current-user process permissions for the purge command;
do not mistake sandbox decryption failure for an invalid or missing token.

### Pricing publication — Wayne ruling

Keep EditorPro pricing on the Save -> build -> deploy workflow. Saving edits
updates the source pricing configuration; a site build copies it to the public
pricing file. Do not silently introduce automatic live price publishing.

### Expedition image delivery

Expedition album IDs are outside the curated `/img/` proxy registry. Preserve
their working public SmugMug thumbnail/lightbox delivery URLs. Build transforms
must not replace those URLs with unregistered `/img/` paths. Release checks
must load real photographs in a browser, not only inspect successful HTML.
