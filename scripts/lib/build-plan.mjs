// Every original complete-build stage, with conservative producer/consumer
// dependencies. Astro starts only after ALL data generators finish.
const generators=[
 ['gen:master-data',[],'src/data/galleryMaps/MasterGalleryData.*'],
 ['gen:chapter-doorway-links',['gen:master-data'],'src/data/*DoorwayAssignments.generated.js'],
 ['gen:image-filename-slugs',['gen:chapter-doorway-links'],'src/data/imageFilenameSlugs.json'],
 ['gen:prefetch-map',['gen:master-data'],'public/galleryPrefetchMap.json'],
 ['gen:image-id-map',['gen:image-filename-slugs'],'src/data/imageIdMap.json; public/imageIdMap.json; netlify/functions/imageIdMap.json'],
 ['gen:artwork-routes',['gen:master-data'],'src/data/artworkRouteHistory.json; src/data/artworkRoutes.generated.json; .netlify/artwork-route-audit.json'],
 ['refresh:promotional-images',['gen:artwork-routes'],'Visible-only fixed promotional selections; .netlify/promotional-image-refresh.json'],
 ['gen:image-sitemaps',['gen:image-filename-slugs','gen:merchant-products'],'public/image-sitemap*.xml'],
 ['gen:merchant-products',['gen:master-data','gen:image-filename-slugs','gen:artwork-routes','reconcile:images'],'public/google-merchant-feed.xml; public/product-sitemap.xml; merchant routing/revision files'],
 ['gen:sitemap',['gen:image-sitemaps','gen:merchant-products'],'src/data/sitemap.ts; public/*sitemap*.xml; .netlify/sitemap-attribution.json'],
 ['gen:sitemap:matches',['gen:sitemap'],'src/data/sitemapMatches.ts'],
 ['gen:story-slider',['gen:image-filename-slugs'],'src/data/storySliderData.ts'],
 ['gen:image-manifest',['gen:image-filename-slugs','gen:image-id-map'],'public/image-manifest.json'],
 ['gen:carousel-pools',['gen:image-id-map','gen:image-manifest'],'public/carouselPools.json; public/section-carousel-pools; src/data/sectionCarouselFiles.generated.json (includes homepage pool audit)'],
 ['reconcile:images',['gen:image-manifest','gen:image-id-map'],'Trust prepared ImageKeys; prepare/verify only new importer-log additions'],
 ['gen:commerce-fulfillment-links',['gen:image-manifest'],'src/data/commerce/smugmugFulfillmentLinks.generated.json'],
 ['gen:commerce-collector-notes',['gen:image-filename-slugs'],'src/data/commerce/collectorNotes.generated.json'],
 ['copy:pricing',['gen:image-filename-slugs'],'public/pricingConfig.json'],
 ['copy:series-data',['gen:image-filename-slugs'],'public/data/seriesRegistry.json'],
 ['gen:engrained-data',['gen:image-filename-slugs'],'public/data/engrainedData.json'],
 ['gen:artwork-search',['gen:master-data','gen:image-filename-slugs','gen:chapter-doorway-links'],'public/artwork-search-index.json'],
];
// All image-URL consumers must see readiness for newly prepared imports. Only
// the metadata producers needed to identify imported ImageKeys run first.
const reconciliationInputs=new Set(['gen:master-data','gen:chapter-doorway-links','gen:image-filename-slugs','gen:image-id-map','gen:image-manifest','reconcile:images']);
for(const [id,dependencies] of generators)if(!reconciliationInputs.has(id)&&!dependencies.includes('reconcile:images'))dependencies.push('reconcile:images');
// The sitemap resolver loads page/component modules and their data imports.
// Wait for every possible producer before importing that graph into Vite.
generators.find(([id])=>id==='gen:sitemap')[1]=generators.map(([id])=>id).filter(id=>!['gen:sitemap','gen:sitemap:matches'].includes(id));
export const buildPlan=[...generators.map(([id,dependencies,outputs])=>({id,dependencies,outputs})),
 {id:'build:astro:fast',dependencies:generators.map(([id])=>id),outputs:'dist; .netlify/build; SSR route budget; collection and Expedition generated snapshots'},
 {id:'copy:redirects',dependencies:['build:astro:fast'],outputs:'dist/_redirects'},
 {id:'sanitize:public-output',dependencies:['copy:redirects'],outputs:'Sanitized dist text; same eligibility/exclusions'},
 {id:'audit:image-imports',dependencies:['sanitize:public-output'],outputs:'Local verification of current import preparation record; no full reference scan'},
 {id:'audit:canonical-host',dependencies:['audit:image-imports'],outputs:'Read-only audit; .netlify/canonical-host-audit.json'},
 // Both audits read the full output tree. Overlapping them was slower on the
 // measured Windows workstation, so retain serial I/O for these two scans.
 {id:'audit:public-smugmug-links',dependencies:['audit:canonical-host'],outputs:'Read-only public URL audit'},
 {id:'guard:deploy:ssr',dependencies:['audit:canonical-host','audit:public-smugmug-links'],outputs:'SSR and full Merchant artifact validation'},
];
