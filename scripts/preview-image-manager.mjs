// Loopback-only preview, with real migration progress and durable review/job controls.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import crypto from 'node:crypto';
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { handleImageManagerRequest } from "../cloudflare-worker/src/analytics/images/route.js";
import { renderImageManagerControl } from "../cloudflare-worker/src/analytics/images/renderer.js";
import { runGalleryImageJob } from "./wild-west-image-batch.mjs";
import { createImageCloudflareClient } from "./lib/image-cloudflare-client.mjs";
import { namedImagePlan } from './lib/named-image-plan.mjs';
import { eligibilityFromPlan, cloudCatalogFromPlan } from './lib/image-eligibility.mjs';

const root = fileURLToPath(new URL("../", import.meta.url)),
  dir = path.join(root, "tmp/image-migration");
const port = 4340,
  origin = "http://127.0.0.1:" + port;
const cloudRunner = process.argv.includes("--cloud-runner");
const manager = new DatabaseSync(path.join(dir, "manager.sqlite"));
const cloudObjects = createImageCloudflareClient(root).objects("k4-images");
if(cloudRunner){
 const executor=await cloudObjects.get('manager/executor.json');
 if(executor&&JSON.parse(executor.toString()).mode==='cloud')throw Error('The cloud converter owns this queue; leave the local cloud-runner stopped.');
}
manager.exec(
  "PRAGMA busy_timeout=5000;CREATE TABLE IF NOT EXISTS manager_objects(key TEXT PRIMARY KEY,value TEXT NOT NULL)",
);
let plan = await namedImagePlan(root);
let catalogVersion;
const write = (key, value) =>
  manager
    .prepare("INSERT OR REPLACE INTO manager_objects VALUES(?,?)")
    .run(key, JSON.stringify(value));
write("manager/catalog.json", { galleries: plan.galleries });
function snapshot() {
  const db = new DatabaseSync(path.join(dir, "registry.sqlite"), {
    readOnly: true,
  });
  try {
    const images = db
      .prepare("SELECT image_id,galleries,state,checksum,assets,last_error FROM migration_images")
      .all();
    const byId = new Map(images.map(image=>[image.image_id,image]));
    const galleries = plan.galleries.map((g) => {
      const members = plan.images.filter(image=>image.galleries.includes(g.id));
      const scan = manager
        .prepare("SELECT value FROM manager_objects WHERE key=?")
        .get("manager/scans/" + g.id);
      return {
        ...g,
        ready: members.filter((i) => byId.get(i.id)?.state === "ready").length,
        requiredConversions: members.reduce(
          (n, i) =>
            n +
            (byId.get(i.id)?.state === "ready"
              ? (JSON.parse(byId.get(i.id).assets || '{}').l?.quality === 75 ? 0 : 1)
              : 3), // A new source revision needs S/M/L; an existing ready L upgrade needs one.
          0,
        ),
        lastScanAt: scan ? JSON.parse(scan.value).completedAt : null,
      };
    });
    let progress = null;
    try {
      progress = JSON.parse(fs.readFileSync(path.join(dir, "progress.json")));
    } catch {}
    const stateCounts = {ready:0,queued:0,running:0,failed:0};
    for (const image of plan.images) stateCounts[byId.get(image.id)?.state || 'queued']++;
    progress = {...(progress||{}),total:plan.imageCount,...stateCounts,requiredDisplayFiles:plan.imageCount*5};
    progress.largeWebpReady=plan.images.filter(image=>{
      const row=byId.get(image.id);return row?.state==='ready'&&JSON.parse(row.assets||'{}').l?.quality===75;
    }).length;
    progress.largeWebpRemaining=stateCounts.ready-progress.largeWebpReady;
    return { galleries, progress, runnerLastSeenAt: new Date().toISOString(), attentionState: {
      readyIds: images.filter(image=>image.state==='ready').map(image=>image.image_id),
      failed: Object.fromEntries(images.filter(image=>image.state==='failed').map(image=>[image.image_id,image.last_error||'Preparation needs review'])),
    } };
  } finally {
    db.close();
  }
}
const storage = {
  async get(key) {
    if(key==='manager/cloud/state.json')return {json:async()=>snapshot().attentionState};
    if(key==='manager/cloud/catalog.json')return {json:async()=>cloudCatalogFromPlan(plan)};
    const value =
      key === "manager/status.json"
        ? snapshot()
        : manager
            .prepare("SELECT value FROM manager_objects WHERE key=?")
            .get(key)?.value;
    if (!value) return null;
    return {
      json: async () => (typeof value === "string" ? JSON.parse(value) : value),
    };
  },
  async put(key, value) {
    write(key, typeof value === "string" ? JSON.parse(value) : value);
    return { etag: key };
  },
  async list({ prefix, limit }) {
    return {
      objects: manager
        .prepare(
          "SELECT key FROM manager_objects WHERE key LIKE ? ORDER BY key LIMIT ?",
        )
        .all(prefix + "%", limit),
    };
  },
};
let working = false;
let syncing = false;
async function stageJobUpdate(id, body) {
  const stage = JSON.parse(fs.readFileSync(path.join(dir, "stage.json"))),
    auth = JSON.parse(fs.readFileSync(path.join(dir, "stage-auth.json")));
  const response = await fetch(stage.origin + "/manager/jobs/" + id, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + auth.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) { const error = new Error('Job state update failed'); error.status = response.status; throw error; }
}
async function syncCloud() {
  if(!cloudRunner)return; // The localhost utility handles manual local jobs only.
  if (syncing) return;
  syncing = true;
  try {
    const version = ['src/data/galleryMaps/MasterGalleryData.mjs','public/image-manifest.json'].map(file=>fs.statSync(path.join(root,file)).mtimeMs).join(':');
    if (version !== catalogVersion) {
      const next = await namedImagePlan(root);
      await cloudObjects.put('manager/eligible.json',Buffer.from(JSON.stringify(eligibilityFromPlan(next))));
      plan = next; catalogVersion = version;
      write('manager/catalog.json',{galleries:plan.galleries});
    }
    const current = {
      ...snapshot(),
      runnerLastSeenAt: cloudRunner ? new Date().toISOString() : null,
    };
    await cloudObjects.put(
      "manager/catalog.json",
      Buffer.from(JSON.stringify({ galleries: plan.galleries })),
    );
    await cloudObjects.put(
      "manager/status.json",
      Buffer.from(JSON.stringify(current)),
    );
    if (!cloudRunner) return;
    const stage = JSON.parse(fs.readFileSync(path.join(dir, "stage.json"))),
      auth = JSON.parse(fs.readFileSync(path.join(dir, "stage-auth.json")));
    let cursor;
    do {
    const response = await fetch(stage.origin + "/manager/jobs" + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), {
      headers: { Authorization: "Bearer " + auth.token },
      signal: AbortSignal.timeout(30000),
    });
    if (response.ok) {
      const body = await response.json();
      cursor = body.cursor;
      for (const job of body.jobs || []) {
        if (!["scan", "batch", "acquire"].includes(job.kind) || job.freeOnly !== true)
          continue;
        manager
          .prepare("INSERT INTO manager_objects VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE json_extract(manager_objects.value,'$.state') != 'running'")
          .run(
            "manager/jobs/" + job.id + ".json",
            JSON.stringify({ ...job, state: 'queued', remote: true }),
          );
      }
    } else throw new Error('Queue transport unavailable');
    } while (cursor);
  } catch {
    /* Requests stay durable; an unavailable runner never marks work complete. */
  } finally {
    syncing = false;
  }
}
async function jobs() {
  if (working) return;
  if (fs.existsSync(path.join(dir, 'batch.lock'))) {
    try { const lock = JSON.parse(fs.readFileSync(path.join(dir, 'batch.lock'))); process.kill(lock.pid, 0); return; }
    catch (error) { if (error.code !== 'ESRCH') return; }
  }
  const row = manager
    .prepare(
      "SELECT key,value FROM manager_objects WHERE key LIKE 'manager/jobs/%' AND json_extract(value,'$.state')='queued' ORDER BY json_extract(value,'$.createdAt') LIMIT 1",
    )
    .get();
  if (!row) return;
  working = true;
  const job = JSON.parse(row.value);
  let heartbeat;
  try {
    job.claimId = crypto.randomUUID();
    if (job.remote) {
      try { await stageJobUpdate(job.id, { state: 'running', claimId: job.claimId }); }
      catch (error) { if (error.status === 409) { job.state = 'claimed elsewhere'; write(row.key, job); return; } throw error; }
      heartbeat = setInterval(() => stageJobUpdate(job.id, { state: 'running', claimId: job.claimId }).catch(() => {}), 60000);
    }
    job.state = "running";
    write(row.key, job);
    if(!job.remote)write(row.key.replace('manager/jobs/','manager/pending/'),job);
    const result = await runGalleryImageJob(job.gallery, job.kind, job.imageId, {localManual:!job.remote});
    job.state = result.failed ? "failed" : "completed";
    job.result = `${result.checked} checked, ${result.changed} updated, ${result.failed} failed`;
    if (result.errors?.length) job.error = `${result.errors[0].imageId}: ${result.errors[0].reason}`;
    if (job.kind === "scan" && !result.failed) {
      const record = { completedAt: new Date().toISOString() };
      write("manager/scans/" + job.gallery, record);
      if (job.remote)
        await cloudObjects.put(
          "manager/scans/" + encodeURIComponent(job.gallery) + ".json",
          Buffer.from(JSON.stringify(record)),
        );
    }
  } catch (error) {
    job.state = !job.remote&&/Cloud publisher busy/.test(error.message)?'queued':'failed';
    job.error = job.state==='queued'?'Waiting for the current cloud publisher.':"Could not complete this gallery job. Retry after checking the batch status.";
  } finally {
    clearInterval(heartbeat);
    if (job.state === 'claimed elsewhere') { working = false; return; }
    if(['completed','failed'].includes(job.state))job.completedAt = new Date().toISOString();
    write(row.key, job);
    if(!job.remote){
      const pending=row.key.replace('manager/jobs/','manager/pending/');
      if(['completed','failed'].includes(job.state))manager.prepare('DELETE FROM manager_objects WHERE key=?').run(pending);
      else write(pending,job);
    }
    if (job.remote)
      try {
        await stageJobUpdate(job.id, {
          claimId: job.claimId,
          state: job.state,
          result: job.result,
          error: job.error,
        });
      } catch {
        /* A failed acknowledgement remains visible remotely for review. */
      }
    working = false;
  }
}
const server = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "same-origin");
  if (req.headers.host !== "127.0.0.1:" + port) {
    res.writeHead(403);
    res.end();
    return;
  }
  try {
    if (req.url?.startsWith("/img/") && ["GET", "HEAD"].includes(req.method)) {
      const stage = JSON.parse(fs.readFileSync(path.join(dir, "stage.json"))),
        auth = JSON.parse(fs.readFileSync(path.join(dir, "stage-auth.json")));
      const response = await fetch(stage.origin + req.url, {
        method: req.method,
        headers: {
          Authorization: "Bearer " + auth.token,
          ...(req.headers["if-none-match"]
            ? { "If-None-Match": req.headers["if-none-match"] }
            : {}),
        },
        signal: AbortSignal.timeout(30000),
      });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    if (req.url === "/" && req.method === "GET") {
      res.setHeader("Content-Type", "text/html;charset=utf-8");
      res.end(
        `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Local Image Manager</title><style>:root{color-scheme:dark;--text:#f2f0e8;--panel:#1b1f18;--line:#343b2f;--muted:#a8ad9f}body{background:#11130f;color:var(--text);font:16px/1.5 system-ui;max-width:1180px;margin:30px auto;padding:18px}button,a{border:1px solid var(--line);background:#24291f;color:inherit;padding:9px 12px;border-radius:7px;text-decoration:none;cursor:pointer}nav{display:flex;gap:10px;flex-wrap:wrap;align-items:center}h1{font-size:26px;color:#d8b46a}</style><h1>Local Image Manager</h1><nav><button disabled>Update with new rows</button><a href="https://edge.k4studios.com/__k4stats/orders" target="_blank" rel="noopener">Open Orders</a>${renderImageManagerControl()}</nav><p>Manual preparation runs on this computer with the free local encoder. Your selected jobs and review confirmations are saved locally.</p><p>Automatic visitor requests are handled online. Prepared image copies are shared with the live website.</p></html>`,
      );
      return;
    }
    if (!req.url?.startsWith("/__k4stats/images/")) {
      res.writeHead(404);
      res.end();
      return;
    }
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 2048) {
        res.writeHead(413);
        res.end();
        return;
      }
    }
    const request = new Request(origin + req.url, {
      method: req.method,
      headers: req.headers,
      ...(["GET", "HEAD"].includes(req.method) ? {} : { body }),
    });
    const result = await handleImageManagerRequest(request, {
      IMAGE_REGISTRY: storage,
    });
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    res.writeHead(503, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Preview is temporarily unavailable." }));
  }
});
server.listen(port, "127.0.0.1", () =>
  {
    fs.writeFileSync(path.join(dir,'manager-runner.json'),JSON.stringify({pid:process.pid,cloudRunner,startedAt:new Date().toISOString(),origin},null,2)+'\n');
    console.log("Image Manager preview: " + origin + "/");
  },
);
setInterval(() => jobs().catch(() => {}), 2000);
if (cloudRunner) setInterval(() => syncCloud().catch(() => {}), 30000);
// Recover local process interruptions; remote leases still arbitrate ownership.
manager.exec("UPDATE manager_objects SET value=json_set(value,'$.state','queued') WHERE key LIKE 'manager/jobs/%' AND json_extract(value,'$.state')='running'");
for(const row of manager.prepare("SELECT key,value FROM manager_objects WHERE key LIKE 'manager/jobs/%' AND json_extract(value,'$.state') IN ('completed','failed')").all()){
 if(!JSON.parse(row.value).remote)manager.prepare('DELETE FROM manager_objects WHERE key=?').run(row.key.replace('manager/jobs/','manager/pending/'));
}
syncCloud();
