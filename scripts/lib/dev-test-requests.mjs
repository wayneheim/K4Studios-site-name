// Browser test default: no live image downloads, analytics, or acquisition.
// Install on the browser context to cover pages, popups, fetch, and preloads.
const placeholder = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#e9e2d9"/></svg>';
export async function controlDevelopmentTestRequests(context, { images = 'placeholder', allowImages = [] } = {}) {
  if (!['placeholder', 'block', 'live'].includes(images)) throw Error('Unknown image test mode');
  const allowed = new Set(allowImages), counts = { imagesBlocked: 0, imagesAllowed: 0, trackingBlocked: 0 };
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (/^\/(?:__k4(?:e|img\/view|track)|edge-event|_state|track)(?:\/|$|\?)/.test(url.pathname)) {
      counts.trackingBlocked++; return route.fulfill({ status: 204, body: '' });
    }
    if (request.resourceType() === 'image' || url.pathname.startsWith('/img/') || url.hostname === 'photos.smugmug.com') {
      if (images === 'live' && allowed.has(url.href)) { counts.imagesAllowed++; return route.fallback(); }
      counts.imagesBlocked++;
      return images === 'block' ? route.abort() : route.fulfill({ status: 200, contentType: 'image/svg+xml', body: placeholder });
    }
    return route.fallback();
  });
  return counts;
}
