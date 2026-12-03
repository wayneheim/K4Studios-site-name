import scraper from '../lib/photo-shoot-26-api-handler.cjs';

// An explicit ESM entry keeps Netlify's generated function independent of
// CommonJS package overrides that can disappear during local rebuilds.
export function createRequestHandler(handler = scraper.handler) {
  return async (request, context) => {
    const url = new URL(request.url);
    const result = await handler({
      httpMethod: request.method,
      queryStringParameters: Object.fromEntries(url.searchParams),
      headers: Object.fromEntries(request.headers),
      body: ['GET', 'HEAD'].includes(request.method) ? null : await request.text(),
    }, context);
    return new Response(result.statusCode === 204 ? null : result.body, {
      status: result.statusCode,
      headers: result.headers,
    });
  };
}

export default createRequestHandler();
