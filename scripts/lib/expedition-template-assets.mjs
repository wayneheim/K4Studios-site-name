const DEPLOY_HOST = /^[a-f0-9]{24}--k4studios\.netlify\.app$/;

export function expeditionAssetOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !DEPLOY_HOST.test(url.hostname) ||
      url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('Use an immutable k4studios Netlify deployment origin.');
  }
  return url.origin;
}

// Saved Expedition HTML outlives individual site builds. Its CSS, islands and
// module scripts must resolve against the deployment that produced them.
export function pinExpeditionAssets(value, origin) {
  const assetOrigin = expeditionAssetOrigin(origin);
  if (typeof value === 'string') {
    return value.replace(/(?<![\w:/.\-])\/_astro\//g, assetOrigin + '/_astro/');
  }
  if (Array.isArray(value)) return value.map(item => pinExpeditionAssets(item, assetOrigin));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) =>
      [key, pinExpeditionAssets(item, assetOrigin)]));
  }
  return value;
}
