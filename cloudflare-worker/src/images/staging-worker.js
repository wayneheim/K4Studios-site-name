import proxy from "../../k4-image-proxy.js";
import { pendingImageJobKey, imageJobKey } from './job-store.js';
import { IMAGE_PROFILE, LEGACY_IMAGE_PROFILE, webpSlot } from './profiles.js';
import { currentImageReady } from './acquisition.js';
export default {
  async fetch(request, env, ctx) {
    if (
      !env.IMAGE_STAGE_TOKEN ||
      request.headers.get("Authorization") !== "Bearer " + env.IMAGE_STAGE_TOKEN
    )
      return new Response("Unauthorized", {
        status: 401,
        headers: { "Cache-Control": "no-store" },
      });
    const url = new URL(request.url);
    if (url.pathname.startsWith("/objects/")) {
      const key = decodeURIComponent(url.pathname.slice("/objects/".length));
      const asset = key.match(
        /^(webp|display)\/(i-[A-Za-z0-9]+)\/([a-f0-9]{32})\/(webp-s60-m50-v1|webp-s60-m50-l75-v2)\/(s|m|l|xl|x2)\.(webp|jpg)$/,
      );
      const validAsset =
        asset &&
        ((asset[1] === "webp" &&
          webpSlot(asset[5], asset[4]) &&
          asset[6] === "webp") ||
          (asset[1] === "display" &&
            !webpSlot(asset[5], asset[4]) &&
            asset[6] === "jpg"));
      const metadata =
        /^registry\/i-[A-Za-z0-9]+\.json$/.test(key) ||
        /^manager\/(catalog|status|review|eligible|executor)\.json$/.test(key) ||
        /^manager\/scans\/[A-Za-z0-9%_.-]+\.json$/.test(key);
      if (!validAsset && !metadata)
        return new Response("Object outside image scope", { status: 403 });
      if (request.method === "GET") {
        const object = await env.IMAGE_REGISTRY.get(key);
        if (!object) return new Response("Not found", { status: 404 });
        return new Response(object.body, {
          headers: {
            "Content-Type": metadata
              ? "application/json"
              : asset[6] === "webp"
                ? "image/webp"
                : "image/jpeg",
            "Cache-Control": "no-store",
          },
        });
      }
      if (request.method === "PUT") {
        const maximum = metadata ? 128 * 1024 : 10 * 1024 * 1024;
        if (Number(request.headers.get("Content-Length")) > maximum)
          return new Response("Too large", { status: 413 });
        const bytes = await request.arrayBuffer();
        if (bytes.byteLength > maximum)
          return new Response("Too large", { status: 413 });
        if (metadata) {
          try {
            JSON.parse(new TextDecoder().decode(bytes));
          } catch {
            return new Response("Invalid metadata", { status: 400 });
          }
        }
        await env.IMAGE_REGISTRY.put(key, bytes, {
          httpMetadata: {
            contentType: metadata
              ? "application/json"
                : asset[6] === "webp"
                ? "image/webp"
                : "image/jpeg",
          },
        });
        return new Response(null, { status: 204 });
      }
      if (request.method === 'DELETE') {
        // Only retire the former L JPEG, after a current, verified L WebP is
        // active. No metadata, XL/X2, or current-generation asset deletion.
        if (!asset || asset[1] !== 'display' || asset[4] !== LEGACY_IMAGE_PROFILE || asset[5] !== 'l' || asset[6] !== 'jpg')
          return new Response('Deletion outside retired L scope', {status:403});
        const pointer = await env.IMAGE_REGISTRY.get(`registry/${asset[2]}.json`);
        const state = pointer ? await pointer.json() : null;
        if (!currentImageReady(state) || state.source.checksum !== asset[3] || state.active.profile !== IMAGE_PROFILE)
          return new Response('Replacement not active', {status:409});
        const replacement = await env.IMAGE_REGISTRY.get(state.active.assets.l.key);
        if (!replacement) return new Response('Replacement missing', {status:409});
        const bytes = await new Response(replacement.body).arrayBuffer();
        const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2,'0')).join('');
        if (digest !== state.active.assets.l.sha256) return new Response('Replacement invalid', {status:409});
        await env.IMAGE_REGISTRY.delete(key);
        return new Response(null, {status:204});
      }
      return new Response("Method not allowed", { status: 405 });
    }
    // Private local-runner transport. Stats retains its own existing administrator gate.
    if (url.pathname === "/manager/jobs" && request.method === "GET") {
      const listing = await env.IMAGE_REGISTRY.list({
        prefix: "manager/pending/",
        limit: 1000,
        ...(url.searchParams.get('cursor') ? {cursor:url.searchParams.get('cursor')} : {}),
      });
      const jobs = await Promise.all(
        listing.objects.map(async (item) => {
          const object = await env.IMAGE_REGISTRY.get(item.key);
          const job = object ? await object.json() : null;
          if (job && ['completed','failed'].includes(job.state)) {
            try {
              await env.IMAGE_REGISTRY.put(imageJobKey(job.id), JSON.stringify(job), {httpMetadata:{contentType:'application/json'}});
              await env.IMAGE_REGISTRY.delete(item.key);
            } catch { /* Keep the authoritative terminal record for the next poll. */ }
          }
          return job;
        }),
      );
      return Response.json(
        { jobs: jobs.filter((job) => job?.state === "queued" || (job?.state === 'running' && Date.parse(job.leaseUntil || '') < Date.now())), cursor: listing.truncated ? listing.cursor : null },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const jobMatch = url.pathname.match(/^\/manager\/jobs\/([a-f0-9-]{36})$/i);
    if (jobMatch && request.method === "POST") {
      const raw = await request.text();
      if (raw.length > 2048) return new Response("Too large", { status: 413 });
      let change;
      try {
        change = JSON.parse(raw);
      } catch {
        return new Response("Invalid job update", { status: 400 });
      }
      const key = pendingImageJobKey(jobMatch[1]), pending = await env.IMAGE_REGISTRY.get(key),
        object = pending || await env.IMAGE_REGISTRY.get(imageJobKey(jobMatch[1]));
      if (!object) return new Response("Job not found", { status: 404 });
      const job = await object.json();
      if (
        !(
          ((job.state === "queued" || (job.state === 'running' && Date.parse(job.leaseUntil || '') < Date.now())) && change.state === "running") ||
          (job.state === "running" &&
            change.claimId === job.claimId &&
            ["running", "completed", "failed"].includes(change.state))
        )
      )
        return new Response("Job state changed", { status: 409 });
      if (change.state === 'running' && !/^[a-f0-9-]{36}$/i.test(change.claimId || '')) return new Response('Claim required', { status: 400 });
      const updated = {
        ...job,
        state: change.state,
        updatedAt: new Date().toISOString(),
        ...(change.state === 'running' ? { claimId: change.claimId, leaseUntil: new Date(Date.now() + 10 * 60 * 1000).toISOString() } : { leaseUntil: null }),
        ...(typeof change.result === "string"
          ? { result: change.result.slice(0, 300) }
          : {}),
        ...(typeof change.error === "string"
          ? { error: change.error.slice(0, 300) }
          : {}),
      };
      const saved = await env.IMAGE_REGISTRY.put(key, JSON.stringify(updated), {
        onlyIf: pending ? { etagMatches: pending.etag } : { etagDoesNotMatch: '*' },
        httpMetadata: { contentType: "application/json" },
      });
      if (saved) {
        try {
          await env.IMAGE_REGISTRY.put(imageJobKey(jobMatch[1]), JSON.stringify(updated), {httpMetadata:{contentType:'application/json'}});
          if (['completed','failed'].includes(updated.state)) await env.IMAGE_REGISTRY.delete(key);
        } catch { /* Pending remains authoritative and repairs history on the next poll. */ }
      }
      return Response.json(
        { saved: !!saved },
        { status: saved ? 200 : 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (!url.pathname.startsWith("/img/"))
      return new Response("Not found", { status: 404 });
    // The stage token belongs only to this service, never to an image origin.
    const headers = new Headers(request.headers);
    headers.delete("Authorization");
    return proxy.fetch(new Request(request, { headers }), env, ctx);
  },
};
