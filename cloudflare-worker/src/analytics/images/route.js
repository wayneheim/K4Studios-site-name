import { createImageJob, recentImageJobIds, pendingImageJobKey, imageJobKey } from '../../images/job-store.js';
import { acquisitionJobId } from '../../images/acquisition.js';
const prefix = "/__k4stats/images";
const response = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      Vary: "Authorization",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
export function nextFreshnessReview(value) {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  const month = new Date(
    Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth() + 3,
      1,
      d.getUTCHours(),
      d.getUTCMinutes(),
      d.getUTCSeconds(),
    ),
  );
  const lastDay = new Date(
    Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0),
  ).getUTCDate();
  month.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return month.toISOString();
}
const read = async (store, key) => {
  const object = await store.get(key);
  return object ? object.json() : null;
};

// The analytics Worker's existing administrator gate must run before this handler.
export async function handleImageManagerRequest(request, env) {
  const url = new URL(request.url),
    path = url.pathname.slice(prefix.length);
  const store = env.IMAGE_REGISTRY;
  if (!store)
    return response({ error: "Image Manager storage is not connected." }, 503);
  try {
    const catalog = await read(store, "manager/catalog.json");
    if (!catalog?.galleries)
      return response({ error: "Image Manager catalog is not ready." }, 503);
    if (path === "/summary" && request.method === "GET") {
      const [status, review] = await Promise.all([
        read(store, "manager/status.json"),
        read(store, "manager/review.json"),
      ]);
      const nextDue = review?.completedAt
        ? nextFreshnessReview(review.completedAt)
        : null;
      let attention = [];
      if (status?.progress?.failed > 0) {
        const [state, sources] = await Promise.all([
          read(store, 'manager/cloud/state.json'),
          read(store, 'manager/cloud/catalog.json'),
        ]);
        const ready = new Set(state?.readyIds || []);
        attention = Object.entries(state?.failed || {})
          .filter(([id]) => /^i-[A-Za-z0-9]+$/.test(id) && !ready.has(id) && (!sources?.images || sources.images[id]))
          .slice(0, 50)
          .map(([imageId, reason]) => {
            const galleryId = (sources?.images?.[imageId] || [])
              .map(index => sources.galleries[index])
              .find(id => catalog.galleries.some(gallery => gallery.id === id));
            const gallery = catalog.galleries.find(gallery => gallery.id === galleryId);
            return { imageId, reason: String(reason || 'Preparation needs review').slice(0, 500),
              gallery: galleryId || null, galleryLabel: gallery?.label || null,
              imageUrl: galleryId ? `https://www.k4studios.com/${galleryId}/${imageId}` : null };
          });
      }
      const ids=await recentImageJobIds(store);
      const records=(await Promise.all(ids.map(async id=>{const [history,pending]=await Promise.all([read(store,imageJobKey(id)),read(store,pendingImageJobKey(id))]);return pending||history;}))).filter(Boolean);
      // Pending is authoritative, including a terminal state whose history
      // write is awaiting retry. Never show an old running history over it.
      const jobs = [...new Map(records.filter(Boolean).map(job=>[job.id,job])).values()];
      return response({
        catalog,
        progress: status?.progress || null,
        attention,
        galleries: status?.galleries || catalog.galleries,
        review: {
          completedAt: review?.completedAt || null,
          nextDue,
          due: !nextDue || Date.now() >= Date.parse(nextDue),
        },
        runnerMode: status?.runnerMode || 'local',
        budget: status?.runnerMode === 'cloud' && status?.budget ? status.budget : {
          provider: "local-sharp",
          cloudflareVerified: false,
          cloudflareRemaining: null,
          cloudflareTransformsUsed: 0,
          remainingLabel: "Local conversion: no per-image charge",
        },
        runnerLastSeenAt: status?.runnerLastSeenAt || null,
        jobs: jobs
          .filter(Boolean)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 30),
      });
    }
    if (
      request.method !== "POST" ||
      !["/review", "/scan", "/batch", "/retry"].includes(path)
    )
      return response({ error: "Not found." }, 404);
    if (
      request.headers.get("origin") !== url.origin ||
      request.headers.get("sec-fetch-site") === "cross-site" ||
      !request.headers.get("content-type")?.startsWith("application/json")
    )
      return response(
        {
          error: "Open Image Manager on the Stats page before making changes.",
        },
        403,
      );
    const raw = await request.text();
    if (raw.length > 2048)
      return response({ error: "Request is too large." }, 413);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return response({ error: "Invalid request." }, 400);
    }
    if (path === "/review") {
      if (body.completed !== true)
        return response(
          { error: "Confirm that the freshness review is completed." },
          400,
        );
      const completedAt = new Date().toISOString();
      await store.put("manager/review.json", JSON.stringify({ completedAt }), {
        httpMetadata: { contentType: "application/json" },
      });
      return response({
        completedAt,
        nextDue: nextFreshnessReview(completedAt),
      });
    }
    if (path === '/retry') {
      if (!/^i-[A-Za-z0-9]+$/.test(body.imageId || '')) return response({error:'Choose a held image.'},400);
      const [state, sources] = await Promise.all([read(store,'manager/cloud/state.json'),read(store,'manager/cloud/catalog.json')]);
      if (state?.readyIds?.includes(body.imageId)) return response({alreadyReady:true});
      if (!state?.failed?.[body.imageId] || !sources?.images?.[body.imageId]) return response({error:'This image is no longer on hold. Refresh status.'},409);
      const gallery = sources.images[body.imageId].map(index=>sources.galleries[index]).find(id=>catalog.galleries.some(gallery=>gallery.id===id));
      if (!gallery) return response({error:'Image is outside the named galleries.'},400);
      const id = await acquisitionJobId(body.imageId), pending = await store.get(pendingImageJobKey(id));
      const previous = pending ? await pending.json() : null;
      if (previous && ['queued','running'].includes(previous.state)) return response({job:previous,alreadyQueued:true},202);
      const job={id,kind:'acquire',imageId:body.imageId,gallery,label:'Image '+body.imageId,state:'queued',createdAt:new Date().toISOString(),freeOnly:true,source:'admin-recheck'};
      if (!await createImageJob(store,job,pending?{etagMatches:pending.etag}:{etagDoesNotMatch:'*'})) return response({error:'This image is being updated. Refresh status.'},409);
      return response({job},202);
    }
    const gallery = catalog.galleries.find((g) => g.id === body.gallery);
    if (!gallery)
      return response({ error: "Select a gallery from the list." }, 400);
    if (path === "/batch" && body.approved !== true)
      return response(
        { error: "Approve the selected gallery batch first." },
        400,
      );
    const job = {
      id: crypto.randomUUID(),
      kind: path.slice(1),
      gallery: gallery.id,
      label: gallery.label,
      state: "queued",
      createdAt: new Date().toISOString(),
      freeOnly: true,
    };
    if (!await createImageJob(store, job)) return response({ error: 'Could not queue this job. Please retry.' },503);
    return response({ job }, 202);
  } catch {
    return response(
      { error: "Image Manager could not complete that request. Please retry." },
      503,
    );
  }
}
