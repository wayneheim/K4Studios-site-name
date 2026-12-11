export const RELEASE_DATA_PATHS=['/','/carouselPools.json','/google-merchant-feed.xml','/merchant-canonical-paths.json','/merchant-release.json','/merchant-catalog-revisions.json','/imageIdMap.json','/image-delivery-catalog.json','/image-manifest.json','/pricingConfig.json','/data/seriesRegistry.json','/data/engrainedData.json','/artwork-search-index.json','/galleryPrefetchMap.json'];
export async function purgeReleaseData(env,files,fetcher=fetch){
 if(!env.IMAGE_PUBLIC_PURGE_TOKEN||!Array.isArray(files)||!files.length||files.length>30)throw Error('Invalid release purge');
 for(const value of files){const url=new URL(value);if(url.origin!=='https://www.k4studios.com'||!RELEASE_DATA_PATHS.includes(url.pathname)||url.hash||url.username||url.password)throw Error('Release purge outside approved data paths');}
 const response=await fetcher('https://api.cloudflare.com/client/v4/zones/bb6ab9b09eedd5be046ef4940b4ffe20/purge_cache',{method:'POST',headers:{Authorization:'Bearer '+env.IMAGE_PUBLIC_PURGE_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({files}),signal:AbortSignal.timeout(30000)});
 if(!response.ok){await response.body?.cancel();throw Error('Release data purge failed');}
 if((await response.json()).success!==true)throw Error('Release data purge failed');return {purged:files.length};
}
