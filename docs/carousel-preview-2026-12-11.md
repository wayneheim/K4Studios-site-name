# Carousel localhost review - 2026-12-11

Latest shared-widget work: [all landing zones with themes](landing-zone-theme-widgets-2026-12-11.md). Nineteen zones now have the finalized widget styling and correct scope, including sixteen newly added widgets. The warmer title tint is now muted #805139 and headings are darker #786858; this supersedes earlier palette values below. Local only.

Status: implemented locally; no production build or deployment. The actual Netlify dev process tree serving ports 8888/4321 was restarted at Wayne's request. The old process had reached its existing 1,000 upstream image-request guard. The new process retains that limit; its inspected sample showed 24 upstream requests and zero errors. No image-cache policy, credentials, Worker, or global limit was changed. One bounded Lenore image request filled the existing development disk cache before restart.

## Homepage

Review: http://localhost:8888

Opening sequence: random cowboy, Lenore (i-9BhX2Lj), random cowboy, non-Western, Western, non-Western. Native American guest frames are excluded from the two opening random cowboy slots; they remain eligible later in the Western rotation. Lenore links to the requested Western Narratives Color chapter, bypasses recent-image filtering, and cannot recur as another original slide. The existing duplicated track continues to provide the scrolling loop.

The fixed descriptor is generated from its authored source into the existing physical /carouselPools.json file, independent of random pool sampling. The current file contains 498 total images, including the override, within the existing 500-image budget. Authored alt text and captions are preserved.

[Homepage browser verification](home-lenore-local-2026-12-11.json): five visits retained Lenore in position 2 while changing positions 1 and 3, verified the cowboy-only opening choices, checked the subsequent alternation and unique IDs, decoded Lenore's real photograph, and checked mobile. No page errors. The final screenshot waits until the existing opening overlay disappears and all first-three photographs decode.

## Section carousels

Review: http://localhost:8888/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West

Navigation determines the gallery set, including Cowboy Portraits at its legacy path outside /Wild-West. Wild West now has eight source galleries, including the two Native American Narratives galleries. The previous filesystem scan omitted Cowboy Portraits, grouped Native American datasets together, and built incorrect root-level links. The shared section selector now uses build-time source pools for all 26 navigation sections with carousel galleries.

Night Raid (i-trZrk2w) is the temporary first-slide override on the Wild West section only. It opens from Western Narratives Color, the largest source gallery. Subsequent slides are random, alternate cowboy/Native where available, cover all eight galleries before repeats in the checked ten-slide sequences, and never repeat an image ID. Color/B&W variants of the same collection cannot be neighbors when another collection is available. Other sections start with a random piece from their largest source gallery. Single-collection sections cannot alternate collection families; their IDs remain unique. Curated non-section/keyword carousel behavior remains on its existing path.

Native American canonical IDs and explicit Native Americans theme memberships prevent guest Native American frames in Cowboy galleries from filling Wild West's cowboy turns. No source artwork, rating, gallery membership, or theme membership was changed for this selection rule.

[Section browser verification](section-carousel-local-2026-12-11.json): five fresh Wild West visits verified the override, all eight source galleries, strict cowboy/Native alternation, unique IDs, and separated collection families. Each visit read exactly one physical JSON pool. A WWII section check started in its largest gallery. The first three actual photographs decoded on both Home and Wild West. No page errors or public Netlify function calls were observed.

Validation: four selector tests cover repeated Wild West selections, every generated section, largest-gallery starts, sparse galleries and shared IDs; the existing build dependency test also passes. The homepage source/image-proxy audit passes for all 498 entries. Generation is attached to the existing carousel build stage, before Astro.

## Serving inventory

The new /section-carousel-pools/*.json resources are physical build-time files. Their production policy in public/_headers is `public, max-age=86400, must-revalidate`; filenames contain content hashes so new content publishes under new URLs. There is no added stale-while-revalidate allowance or runtime refresh. A failed static fetch does not fall through to an API or function. New source content requires a build and release; visitor choices randomize within that release's saved gallery pools. Existing section HTML remains prerendered, and homepage /carouselPools.json retains its existing serving policy. Local Vite responses use development revalidation behavior.

No new SSR routes, functions, schedules, request-time APIs, or transaction renders. Added Netlify browsing invocations/day: 0; added Netlify transaction invocations/day: 0; added ongoing Cloudflare invocations/day: 0. Existing image delivery continues through the approved image proxy.

Remaining SSR is unchanged: one admin lane comprising /admin/GalleryDataSwapper, /admin/gallerydataswapper and /admin/print/certificate/:certificateId plus its lowercase alias. Data Swapper retains its existing no-cache behavior; certificates have no explicit source cache override. The prior partial Dec 8 24-hour sample observed zero admin markers across 29 functions; it is not a complete daily rate or a hard budget and was not remeasured here. The existing /api/cart/quote compatibility endpoint remains SSR, cache: no-store, with zero expected calls from active checkout (Cloudflare commerce); direct traffic is unmeasured. See the [rollout inventory](theme-rollout-preview-2026-12-11.md) for the unchanged release lanes.

Publication remains pending local preview clearance. Any later release needs the affected section HTML/client bundles and new content-hashed pool files together, plus the existing homepage carousel-data release refresh. No production purge was performed.

## Western Narratives follow-up

Wayne requested tighter heading tracking and Cough and Covenant (i-HBRmWg4) first on /Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives. That page now uses -0.025em heading tracking, with its wording and font size retained, and a page-specific first-slide override generated from Western Narratives Color. Night Raid remains the separate Wild West section override; Lenore remains the homepage center override.

[Follow-up browser verification](western-narratives-heading-carousel-local-2026-12-11.json): the actual Glegoo font was loaded for measurements. The heading occupies one line at 1580px, 1440px and 1280px, and wraps naturally without overflow at 390px. Three visits kept Cough and Covenant first with unique image IDs; the real photograph decoded successfully. No browser page errors. Existing section-selector tests pass. No additional serving policy, function, SSR, schedule, or deployment changes.

Western Narratives keyword-link follow-up: the two definition paragraphs now pass through the existing autoLinkKeywordsInText pipeline. Their copy is unchanged. K4-Sem registers narrative Western photography as a higher-priority image phrase, so the current zone page links it to a narrative artwork instead of suppressing a self-link. Other pages retain the canonical Western Narratives landing target. One-Image Movie uses its existing /Other/One-Image-Movie definition mapping, including trademark variants; no authored anchor or duplicate semantic definition was added. [Local link verification](narrative-western-kwlinks-local-2026-12-11.json) checked kw-link anchors, no nested anchors, both target pages returning 200, off-zone behavior and trademark variants. All six existing keyword-body regression checks passed. No serving or deployment changes.

Western Narratives spacing follow-up: removed stacked paragraph/section/wrapper/navigation spacing between the definition copy and its tombstone divider using page-local CSS. After Wayne requested more breathing room than the 20px and 32px previews, the measured gap is now 64px on desktop and mobile, reduced from the original 144px and 112px respectively. All four gallery doors remain. [Spacing verification](narrative-tombstone-spacing-local-2026-12-11.json). No shared tombstone style or serving policy changed; local only.

The Western Narratives introduction is now centered at a 1040px maximum width, widened from 860px. Its tombstone divider also uses a 1040px maximum and matches the intro block's measured desktop width. Other story blocks keep their existing width. Desktop/mobile checks confirm no horizontal overflow and preserve the 64px tombstone gap. [Width verification](narrative-intro-width-local-2026-12-11.json). Local only.

The four Western Narratives tombstones now occupy a centered 800px row instead of 900px, bringing the cards closer together while retaining their individual size and the separate 1040px divider. Mobile remains responsive without horizontal overflow.

Latest spacing adjustment: added 16px above the intro title (top padding now 48px) and another 16px above the divider (text-to-divider gap now 64px). Verified at desktop and mobile widths; widths and card spacing remain unchanged.

Wild West theme-box correction: Wayne requested the Western Narratives zone widget include all Wild West galleries, replacing its previous four-narrative-gallery scope. Both the Wild West and Western Narratives zone widgets now include all 60 gallery-scoped themes, with source gallery/tone labels, five initially shown and More exposing the other 55. Their structured data also lists all 60. Duplicate display names retain their distinct memberships and /all filter URLs; individual gallery landing feature limits are unchanged. Removed the obsolete collectionHref shortcut from the Native Americans Color guest theme and its hard-coded renders in ThemeBlock and the collection browser. The actual Native Americans theme and canonical Native American galleries remain. [Browser verification](wild-west-theme-box-local-2026-12-11.json) passed on both zone pages; 65 existing theme tests passed. Local only, with no serving-policy or function changes.

Scope correction from Wayne: Western Narratives must include only the four galleries in its tombstones. Its widget and structured data are restored to 36 themes (17 Narrative Color, 15 Narrative B/W, four Native American Narrative Color; Native American Narrative B/W has no named themes). Source labels and removal of the obsolete extra shortcut remain. The parent Wild West section retains its full 60-theme scope. This supersedes the earlier expansion of the Narrative widget. Local browser verification passed.

Theme display refinement from Wayne: use title text only, with no visible gallery sublabels. B/W entries whose title also appears in Color use neutral gray text; other titles retain their normal style. Accessible source labels remain for duplicate names, and descriptions still appear on mouseover. The Narrative widget remains scoped to its four galleries and 36 themes. Local browser verification confirmed 14 gray B/W duplicates and working hover descriptions; see narrative-theme-title-style-local-2026-12-11.json. This supersedes earlier visible gallery-label styling.

Cowboy Portraits heading refinement: the visible H1 now uses an explicit dash-free break after Cowboy Fine Art Photography, followed by Western Cowboy Portraits in Painterly Fine Art. The linked first phrase remains linked through ZoneH1Text, with an opt-in breakAtDash setting; other zone headings retain their existing behavior. Verified with Glegoo at desktop widths (exactly two lines) and mobile (natural wrapping without overflow). See cowboy-portrait-heading-local-2026-12-11.json. Local only.
