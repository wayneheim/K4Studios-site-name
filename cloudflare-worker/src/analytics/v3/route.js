import { getV3CoreSummary, getV3Diagnostics, getV3EntryVisits } from './queries.js';
import { renderDashboardV3, renderV3Diagnostics, renderEntryVisits } from './renderer.js';
import { updateV3Rollups } from './updater.js';
import {getRetentionStatus,runRetention} from '../retention.js';

function normalizeWindow(value) { return ['today', 'yesterday', '7d', '30d'].includes(value) ? value : 'today'; }
function responseHeaders(type) { return { 'Content-Type': type, 'Cache-Control': 'no-store, no-cache, must-revalidate', Pragma: 'no-cache', Expires: '0', Vary: 'Authorization' }; }

export async function handleDashboardV3Request(request, env) {
  try {
    const url = new URL(request.url);
    const summary = await getV3CoreSummary(env, { windowKey: normalizeWindow(url.searchParams.get('window')) });
    try {summary.retention=await getRetentionStatus(env);} catch {summary.retention={status:'Cleanup status unavailable; no cleanup requested',stale:true};}
    return new Response(renderDashboardV3({ summary }), { headers: responseHeaders('text/html; charset=utf-8') });
  } catch (error) {
    return new Response(`V3 dashboard error: ${error?.message || String(error)}`, { status: 500, headers: responseHeaders('text/plain; charset=utf-8') });
  }
}

export async function handleRetentionRequest(request,env) {
  if(request.method!=='POST')return new Response('Method not allowed',{status:405,headers:responseHeaders('text/plain')});
  const origin=request.headers.get('Origin');
  if((origin && origin!==new URL(request.url).origin) || request.headers.get('Sec-Fetch-Site')==='cross-site'
      || !request.headers.get('Content-Type')?.startsWith('application/json'))
    return new Response('Same-origin JSON request required',{status:403,headers:responseHeaders('text/plain')});
  try {
    return new Response(JSON.stringify(await runRetention(env)),{headers:responseHeaders('application/json; charset=utf-8')});
  }catch{return new Response(JSON.stringify({ok:false,status:'Cleanup verification failed; no further work requested'}),
    {status:503,headers:responseHeaders('application/json; charset=utf-8')});}
}

export async function handleDashboardV3UpdateRequest(request, env) {
  try {
    const url = new URL(request.url);
    const result = await updateV3Rollups(env, { maxRows: url.searchParams.get('maxRows') || 5000 });
    return new Response(JSON.stringify(result), { headers: responseHeaders('application/json; charset=utf-8') });
  } catch (error) {
    return new Response(JSON.stringify({ error: error?.message || String(error) }), { status: 500, headers: responseHeaders('application/json; charset=utf-8') });
  }
}

export async function handleDashboardV3DiagnosticsRequest(request, env) {
  try {
    const url = new URL(request.url);
    const data = await getV3Diagnostics(env, { windowKey: normalizeWindow(url.searchParams.get('window')) });
    return new Response(renderV3Diagnostics(data), { headers: responseHeaders('text/html; charset=utf-8') });
  } catch (error) {
    return new Response(`V3 diagnostics error: ${error?.message || String(error)}`, { status: 500, headers: responseHeaders('text/plain; charset=utf-8') });
  }
}

export async function handleDashboardV3EntryVisitsRequest(request, env) {
  try {
    const url = new URL(request.url);
    const path = url.searchParams.get('path');
    let cursor = null;
    try { cursor = JSON.parse(url.searchParams.get('cursor') || 'null'); } catch { /* invalid below */ }
    if (!path?.startsWith('/') || path.length > 2048 || (url.searchParams.has('cursor')
      && (!/^\d{4}-\d{2}-\d{2}$/.test(cursor?.day || '') || typeof cursor?.sessionId !== 'string' || cursor.sessionId.length > 256))) {
      return new Response('Invalid entry path or cursor', { status: 400, headers: responseHeaders('text/plain; charset=utf-8') });
    }
    const data = await getV3EntryVisits(env, { path, cursor, windowKey: normalizeWindow(url.searchParams.get('window')) });
    return new Response(JSON.stringify({ html: renderEntryVisits(data.visits), nextCursor: data.nextCursor }),
      { headers: responseHeaders('application/json; charset=utf-8') });
  } catch (error) {
    return new Response(JSON.stringify({ error: error?.message || String(error) }),
      { status: 500, headers: responseHeaders('application/json; charset=utf-8') });
  }
}
