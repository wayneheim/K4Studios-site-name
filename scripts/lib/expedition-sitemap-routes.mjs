export function expeditionSitemapRoutes(registry,siteUrl='https://www.k4studios.com'){
  if(!Array.isArray(registry)||registry.some(entry=>!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.slug||'')))throw new Error('Invalid Expedition registry.');
  return [...new Set(registry.map(entry=>entry.slug))].map(slug=>({
    loc:`${siteUrl}/Other/Expeditions/${slug}`,lastmod:undefined,changefreq:'weekly',priority:0.6,
  }));
}
