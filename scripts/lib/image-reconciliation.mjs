// Build/administration only. Never imported by a public page or client bundle.
export async function listPhysicalObjects(client, bucket, prefix, { onPage = () => {} } = {}) {
  const objects = [], cursors = new Set();
  let cursor, requests = 0;
  do {
    const query = new URLSearchParams({ prefix, per_page: '1000' });
    if (cursor) query.set('cursor', cursor);
    const response = await client.request(`r2/buckets/${bucket}/objects?${query}`);
    const data = await response.json();
    if (!response.ok || !data.success || !Array.isArray(data.result)) throw Error('R2 inventory unavailable');
    requests++;
    objects.push(...data.result);
    onPage({ prefix, requests, objects: objects.length });
    const page = data.result_info;
    if(page?.is_truncated!==undefined&&typeof page.is_truncated!=='boolean')throw Error('Invalid R2 pagination flag');
    // The REST API omits false on its final page. A full page without an
    // explicit terminal flag is ambiguous and must not be treated as complete.
    if (page?.is_truncated === undefined && (page?.cursor || data.result.length >= 1000)) throw Error('R2 inventory pagination is not explicit');
    cursor = page?.is_truncated ? page.cursor : undefined;
    if (page?.is_truncated && (!cursor || cursors.has(cursor))) throw Error('R2 inventory pagination incomplete');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return { objects, requests };
}

export function comparePhysicalAssets(expected, objects) {
  const physical = new Map(objects.map(object => [object.key, object]));
  const present = [], missing = [], mismatched = [];
  for (const asset of expected) {
    const object = physical.get(asset.key);
    if (!object) { missing.push(asset); continue; }
    const type = object.http_metadata?.contentType || object.httpMetadata?.contentType;
    const expectedType = asset.contentType || (/\.webp$/i.test(asset.key) ? 'image/webp' : 'image/jpeg');
    const custom=object.custom_metadata||object.customMetadata||{};
    const revisionMismatch=asset.publishedRevision && (custom.revision!==asset.publishedRevision || custom.sha256!==asset.sha256);
    if (Number(object.size) !== asset.bytes || (type && type !== expectedType) || revisionMismatch) {
      mismatched.push({ ...asset, actualBytes: Number(object.size), actualContentType: type });
    } else present.push(asset);
  }
  return { present, missing, mismatched };
}
