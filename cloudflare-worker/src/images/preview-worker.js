import proxy from "../../k4-image-proxy.js";
import { handleImageView } from './acquisition.js';
import { handleImageManagerRequest } from '../analytics/images/route.js';
import { renderImageManagerControl } from '../analytics/images/renderer.js';

function adminAllowed(request, env) {
  if (!env.IMAGE_PREVIEW_ADMIN_PASSWORD) return false;
  const expected = 'Basic ' + btoa('admin:' + env.IMAGE_PREVIEW_ADMIN_PASSWORD);
  return request.headers.get('Authorization') === expected;
}

// Public display-only companion for Netlify draft sites. Administrative R2
// transport stays on the separate bearer-protected staging Worker.
export function createImagePreviewWorker(imageProxy = proxy) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (url.pathname === '/__k4img/view') return handleImageView(request, env);
      if (url.pathname === '/__k4stats' || url.pathname.startsWith('/__k4stats/images/')) {
        if (!adminAllowed(request, env)) return new Response('Authentication required', {
          status: 401, headers: { 'WWW-Authenticate': 'Basic realm="K4 image testing"', 'Cache-Control': 'no-store' },
        });
        if (url.pathname === '/__k4stats' && request.method === 'GET') return new Response(
          `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Image controls — test</title><style>body{background:#11130f;color:#f2f0e8;font:16px/1.5 system-ui;max-width:1100px;margin:40px auto;padding:20px}button{background:#24291f;color:inherit;border:1px solid #68755e;border-radius:7px;padding:10px;cursor:pointer}</style><h1>Image controls — test</h1><nav>${renderImageManagerControl()}</nav><p>Private test controls. Gallery jobs wait for the current batch. The local converter must stay connected; production delivery is unchanged.</p></html>`,
          { headers: { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'same-origin' } });
        // Netlify proxies this request. Preserve its browser origin for the
        // manager's existing same-origin POST check; no arbitrary origins.
        const origin = request.headers.get('Origin');
        if (request.method === 'POST') {
          if (!String(env.IMAGE_VIEW_ORIGINS || '').split(',').includes(origin)) return new Response('Forbidden', { status: 403 });
          const publicUrl = new URL(request.url); publicUrl.protocol = new URL(origin).protocol; publicUrl.host = new URL(origin).host;
          return handleImageManagerRequest(new Request(publicUrl, request), env);
        }
        return handleImageManagerRequest(request, env);
      }
      const analytics = /^\/(?:__k4e|_state|track|edge-event|__k4track\/event)(?:\/|$)/.test(url.pathname);
      if (analytics) return new Response(null, { status: 204 });
      if (!url.pathname.startsWith("/img/"))
        return new Response("Not found", { status: 404 });
      if (!["GET", "HEAD"].includes(request.method))
        return new Response("Method not allowed", { status: 405 });
      if (/^\/img\/[^/]+\/x2(?:\/|\.)/i.test(url.pathname))
        return new Response("Not found", { status: 404 });
      const response = await imageProxy.fetch(request, {
        ...env,
        IMAGE_R2_ENABLED: "true",
        IMAGE_R2_X2_ENABLED: "false",
        ANALYTICS_ENABLED: "false",
      }, ctx);
      const headers = new Headers(response.headers);
      headers.set("X-Robots-Tag", "noindex, nofollow");
      return new Response(response.body, { status: response.status, headers });
    },
  };
}

export default createImagePreviewWorker();
