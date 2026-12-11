// Approval-stage policy prototype. Not imported by any deployed Worker or page.
export function publicAliasResponse(stored, request, proof, now = Date.now()) {
  if (stored.status !== 200) return stored;
  if (!['s', 'm', 'l'].includes(proof?.slot) || proof?.kind !== 'current-published-generation' ||
      !Number.isFinite(proof.validatedAt) || now - proof.validatedAt > 1000 || proof.validatedAt > now ||
      !proof.publishedEtag || proof.publishedEtag !== proof.selectedEtag || stored.headers.get('ETag') !== proof.publishedEtag)
    throw Error('Current published generation must be validated before alias freshness changes');
  const headers = new Headers(stored.headers);
  // This is a newly validated stable-alias response. The immutable body's Age
  // describes a different internal cache key, not this alias validation time.
  headers.delete('Age'); headers.delete('Expires');
  headers.set('Date', new Date(proof.validatedAt).toUTCString());
  headers.set('Cache-Control', 'public, max-age=86400, must-revalidate');
  const tags = (request.headers.get('If-None-Match') || '').split(',').map(tag => tag.trim().replace(/^W\//, ''));
  const unchanged = ['GET', 'HEAD'].includes(request.method) && (tags.includes('*') || tags.includes(proof.publishedEtag));
  if (unchanged) headers.delete('Content-Length');
  return new Response(unchanged || request.method === 'HEAD' ? null : stored.body, { status: unchanged ? 304 : 200, headers });
}
