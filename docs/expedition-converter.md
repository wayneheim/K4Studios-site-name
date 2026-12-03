# Create Expedition

Open **Create Expedition** in EditorPro's top action row. The current dataset
is preselected when it is a Photo-Shoots master. Otherwise choose a scrape.

1. Select a saved `src/data/Other/Photo-Shoots/**/*.mjs` master.
2. Review the suggested title, year, page address and source SmugMug gallery URL.
3. Select the gallery landing page that Released images should link to.
4. Click **Create Expedition listing**. The tool scans the current physical
   `public/imageIdMap.json` and creates the listing in one step, then reports
   the gallery total and graduated count. It prepares local files; it does not publish.

The scan considers `/Galleries/` and `/Other/K4-Select-Series/` homes. Archive
and Photo-Shoots homes do not qualify. The source ghost is excluded. Matches
receive today's Eastern calendar date unless a graduation date already exists.
Old matches' dates are recorded discovery dates, not reconstructed historical
promotion dates. Existing graduation entries and dates are retained.

The master `.mjs` is never rewritten. The converter creates/merges its sibling
`.graduated.json`, appends to `src/data/Other/Expeditions/registry.json`, updates
the generated graduation imports and pagination counts, and saves a gallery
snapshot. Missing display URLs may be read through saved SmugMug authorization;
no image files are downloaded or saved by the converter. Missing display URLs
trigger a confirmation first; declining stops creation without any API lookup
or file writes. Approval applies only to that conversion attempt.

Every entry uses the same gallery component, watermark, release badges,
pagination, sitemap enumeration and five Expedition print products. Changes to
the form/source/manifest after review require another scan. Duplicate sources,
gallery URLs and slugs are refused. File write failures trigger rollback.

## Publication and the pending refresh limitation

New entries are marked `refreshIntegration: "pending"`. Wayne explicitly chose
to leave automatic refresh integration pending on December 1, 2026. The
converter does not edit the refresh worker's sources, schedules or credentials,
and does not deploy any worker or the site.

Publish the normal site build to release the listing, and publish the updated
commerce worker so its catalog recognizes the new Expedition products. Both
consumers use the same registry. The build produces physical HTML/JSON; this
adds no public serverless loader or SSR route.

Pending entries and the Expedition index use saved site HTML so an older R2
index cannot hide newly converted listings. Existing active gallery refresh
continues unchanged. For pending entries, new source images require rescraping
the master and another build/publish. This is an **interim freshness limitation**,
not completion of automatic Expedition freshness. Refresh registration and its
release need separate approval; changing the registry flag alone is insufficient.

## Checks

- `node --test scripts/expedition-converter.test.mjs`
- `node --test scripts/expedition-converter-integration.test.mjs`
- With the Astro dev server running: `node --test scripts/expedition-converter.browser.test.mjs`

Save and integration tests use temporary fixtures. Browser create requests are
intercepted, so testing cannot register a real listing or add graduation data.
