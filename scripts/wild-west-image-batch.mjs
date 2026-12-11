// Explicit approved five-size batch: S/M/L WebP, XL/X2 display JPEGs. No masters.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { api } from "./inspect-smugmug-owner.mjs";
import { createImageCloudflareClient } from "./lib/image-cloudflare-client.mjs";
import { wildWestPlan, BATCH_PROFILE } from "./lib/wild-west-image-plan.mjs";
import { namedImagePlan } from "./lib/named-image-plan.mjs";
import { imageStorageGuard } from './lib/image-storage-guard.mjs';
import { currentImageReady } from '../cloudflare-worker/src/images/acquisition.js';
import { LEGACY_IMAGE_PROFILE, imageAssetLocation } from '../cloudflare-worker/src/images/profiles.js';
import { acquireCloudLocalPublisher } from './lib/image-cloud-local-publisher.mjs';
import { confirmedNominalDisplaySize } from '../cloudflare-worker/src/images/display-dimensions.js';

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = path.join(root, "tmp/image-migration");
fs.mkdirSync(dir, { recursive: true });
const cf = createImageCloudflareClient(root),
  bucket = "k4-images",
  store = cf.objects(bucket);
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
async function physicalRegisteredAssets(pointer) {
  if(!currentImageReady(pointer))return {};
  const present={};
  for(const slot of ['s','m','l','xl','x2']){
    const asset=pointer.active.assets[slot],bytes=await store.get(asset.key);
    if(bytes&&bytes.length===asset.bytes&&sha(bytes)===asset.sha256)present[slot]=asset;
  }
  return present;
}
const physicallyReady=async pointer=>Object.keys(await physicalRegisteredAssets(pointer)).length===5;
const sizeNames = {
  S: "ImageSizeSmall",
  M: "ImageSizeMedium",
  L: "ImageSizeLarge",
  XL: "ImageSizeXLarge",
};
const slots = ["s", "m", "l", "xl", "x2"];
const mappedDesignator = (item,slot) => slot === 'x2' ? 'X2' : String(item.sources[slot] || '').match(/\/(S|M|L|XL)\//)?.[1] || slot.toUpperCase();
const uri = (x) => (typeof x === "string" ? x : x?.Uri);
let stop = false;
process.on("SIGINT", () => {
  stop = true;
});
process.on("SIGTERM", () => {
  stop = true;
});
let db;
let storageGuard;
let cloudLocalSession;
async function assertLocalPublisherAllowed(localManual=false){
 const mode=await store.get('manager/executor.json');
 if(mode&&JSON.parse(mode.toString()).mode==='cloud'){
  if(!localManual)throw Error('Cloud publisher active; use the local utility for a manual batch');
  cloudLocalSession=await acquireCloudLocalPublisher(root);
 }
}
const now = () => new Date().toISOString();
function acquirePublisherLock(filename, extra = {}) {
  try {
    const handle = fs.openSync(filename, 'wx');
    fs.writeFileSync(handle, JSON.stringify({pid:process.pid,startedAt:now(),...extra}));
    return handle;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const contents = fs.readFileSync(filename, 'utf8');
    const previous = JSON.parse(contents);
    if (!Number.isInteger(previous.pid) || previous.pid < 1) throw error;
    try { process.kill(previous.pid, 0); throw error; }
    catch (alive) { if (alive.code !== 'ESRCH') throw alive; }
    if (fs.readFileSync(filename, 'utf8') !== contents) throw error;
    fs.renameSync(filename, filename+'.stale-'+Date.now());
    const handle = fs.openSync(filename, 'wx');
    fs.writeFileSync(handle, JSON.stringify({pid:process.pid,startedAt:now(),...extra}));
    return handle;
  }
}
const safeError = (e) =>
  /^(Cloudflare HTTP \d+|SmugMug HTTP \d+|API HTTP \d+|Free storage could not be verified|Free storage guard reached|Source changed during preparation|Missing source checksum|Missing mapped display size|Source derivative is watermarked|Invalid display source(?: in plan)?|Source JPEG validation failed|Output validation failed|R2 verification failed|Gallery scope exceeds.*)$/.test(
    e.message,
  )
    ? e.message
    : "Image preparation failed; retry available";

function initialize(plan, recover = false) {
  db = new DatabaseSync(path.join(dir, "registry.sqlite"));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS migration_images(image_id TEXT PRIMARY KEY,galleries TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'queued',checksum TEXT,serial INTEGER,last_updated TEXT,assets TEXT,last_error TEXT,attempts INTEGER NOT NULL DEFAULT 0,updated_at TEXT);
    CREATE TABLE IF NOT EXISTS migration_conversions(id TEXT PRIMARY KEY,image_id TEXT NOT NULL,checksum TEXT NOT NULL,slot TEXT NOT NULL,asset TEXT NOT NULL,path TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS migration_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);
  if (recover)
    db.exec("UPDATE migration_images SET state='queued' WHERE state='running'");
  // Upgrade the interrupted S/M-only run without throwing away its verified conversions.
  for (const row of db
    .prepare("SELECT image_id,assets FROM migration_images WHERE state='ready'")
    .all()) {
    const assets = JSON.parse(row.assets || "{}");
    if (!slots.every((slot) => assets[slot]))
      db.prepare(
        "UPDATE migration_images SET state='queued' WHERE image_id=?",
      ).run(row.image_id);
  }
  const insert = db.prepare(
    "INSERT INTO migration_images(image_id,galleries) VALUES(?,?) ON CONFLICT(image_id) DO UPDATE SET galleries=excluded.galleries",
  );
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const image of plan.images)
      insert.run(image.id, JSON.stringify(image.galleries));
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  db.prepare("INSERT OR REPLACE INTO migration_meta VALUES(?,?)").run(
    "plan",
    JSON.stringify({
      galleries: plan.galleries,
      images: plan.imageCount,
      profile: BATCH_PROFILE,
    }),
  );
}
function progress(plan) {
  const counts = Object.fromEntries(
    db
      .prepare(
        "SELECT state,COUNT(*) AS n FROM migration_images GROUP BY state",
      )
      .all()
      .map((r) => [r.state, r.n]),
  );
  const value = {
    scope: plan.scope,
    profile: BATCH_PROFILE,
    total: plan.imageCount,
    ready: counts.ready || 0,
    running: counts.running || 0,
    queued: counts.queued || 0,
    failed: counts.failed || 0,
    conversionsPrepared: db
      .prepare(
        "SELECT COUNT(*) AS n FROM migration_conversions WHERE slot IN ('s','m','l') AND json_extract(asset,'$.contentType')='image/webp'",
      )
      .get().n,
    displayFilesPrepared: db
      .prepare("SELECT COUNT(*) AS n FROM migration_conversions")
      .get().n,
    requiredDisplayFiles: plan.imageCount * 5,
    slots,
    cloudflareTransformsUsed: 0,
    encoder: "local-sharp",
    bucket,
    updatedAt: now(),
    stopped: stop,
  };
  const tmp = path.join(dir, `progress.${process.pid}.next.json`);
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(tmp, path.join(dir, "progress.json"));
  const entries = {};
  for (const r of db
    .prepare(
      "SELECT image_id,checksum,assets FROM migration_images WHERE state='ready'",
    )
    .all())
    entries[r.image_id] = {
      checksum: r.checksum,
      profile: JSON.parse(r.assets).l?.quality === 75 ? BATCH_PROFILE : LEGACY_IMAGE_PROFILE,
      variants: JSON.parse(r.assets),
    };
  const manifest = {
    version: 1,
    updatedAt: now(),
    enabled: false,
    images: entries,
  };
  const readinessTmp = path.join(dir, `readiness.${process.pid}.next.json`);
  fs.writeFileSync(readinessTmp, JSON.stringify(manifest));
  fs.renameSync(readinessTmp, path.join(dir, "readiness.json"));
  return value;
}
async function metadata(id) {
  const response = await api("/api/v2/image/" + id.slice(2), true, {
    _verbosity: 3,
    _expand: "ImageSizeDetails",
  });
  const image = response.body.Response.Image;
  if (!/^[a-f0-9]{32}$/.test(image?.ArchivedMD5 || ""))
    throw new Error("Missing source checksum");
  const detailUri = uri(image.Uris.ImageSizeDetails);
  const details =
    response.body.Expansions?.[detailUri]?.ImageSizeDetails ||
    (await api(detailUri)).body.Response.ImageSizeDetails;
  return { image, details };
}
export async function displaySources(item, image, details) {
  if (!details.ImageSizeXLarge) details.ImageSizeXLarge = (await api(image.Uri + '!sizexlarge')).body.Response.ImageSizeXLarge;
  if (!details.ImageSizeX2Large) details.ImageSizeX2Large = (await api(image.Uri + '!sizex2large')).body.Response.ImageSizeX2Large;
  return Object.fromEntries(slots.map(slot => {
    const designator = mappedDesignator(item,slot);
    const source = slot === 'x2' ? details.ImageSizeX2Large : details[sizeNames[designator]];
    if (!source?.Url) throw new Error('Missing mapped display size');
    const url = new URL(source.Url);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.smugmug.com') || !url.pathname.includes('/'+item.id+'/') || /\/O\//.test(url.pathname)) throw new Error('Invalid display source');
    return [slot, source];
  }));
}
async function jpeg(url, width, height, id, confirmation=null) {
  let target = new URL(url);
  for (let n = 0; n < 5; n++) {
    if (
      target.protocol !== "https:" ||
      !target.hostname.endsWith(".smugmug.com") ||
      !target.pathname.includes("/" + id + "/") ||
      /\/O\//.test(target.pathname)
    )
      throw new Error("Invalid display source");
    const r = await fetch(target, {
      headers: { Accept: "image/jpeg", "Cache-Control": "no-cache" },
      redirect: "manual",
      signal: AbortSignal.timeout(30000),
    });
    if (
      [301, 302, 303, 307, 308].includes(r.status) &&
      r.headers.get("location")
    ) {
      const next = new URL(r.headers.get("location"), target);
      await r.body?.cancel();
      target = next;
      continue;
    }
    if (!r.ok) {
      await r.body?.cancel();
      throw new Error("SmugMug HTTP " + r.status);
    }
    if (Number(r.headers.get("content-length")) > 20 * 1024 * 1024) {
      await r.body?.cancel();
      throw new Error("Source JPEG validation failed");
    }
    const bytes = Buffer.from(await r.arrayBuffer());
    if (bytes.length > 20 * 1024 * 1024 || bytes[0] !== 255 || bytes[1] !== 216)
      throw new Error("Source JPEG validation failed");
    const m = await sharp(bytes).metadata();
    const confirmed = confirmation && confirmedNominalDisplaySize(confirmation.sourceSnapshot,
      {Url:url,Width:width,Height:height,Watermarked:confirmation.watermarked},m,confirmation.sourceSha256,sha(bytes));
    if (m.format !== "jpeg" || ((m.width !== width || m.height !== height) && !confirmed)) {
      const error = new Error("Source JPEG validation failed");
      error.dimensionMismatch = m.format === "jpeg";
      error.sourceSnapshot = {Url:url,Width:width,Height:height};
      error.sourceSha256 = sha(bytes);
      throw error;
    }
    return bytes;
  }
  throw new Error("Invalid display source");
}
async function upgradeLarge(item, row) {
  const key = `registry/${item.id}.json`;
  const raw = await store.get(key);
  if (!raw) return false;
  const previous = JSON.parse(raw.toString());
  const current = (await api('/api/v2/image/' + item.id.slice(2), true,
    {_filter:'ImageKey,ArchivedMD5,Serial,LastUpdated'})).body.Response.Image;
  if (current.ArchivedMD5 !== row.checksum || current.Serial !== row.serial ||
      previous.source?.checksum !== row.checksum || previous.source.serial !== row.serial ||
      previous.active?.checksum !== row.checksum || (previous.active.serial !== undefined && previous.active.serial !== row.serial)) return false;
  const assets = JSON.parse(row.assets);
  const old = assets.l;
  if (!old || old.watermarked !== false) throw new Error('Source derivative is watermarked');
  const candidates = db.prepare("SELECT path FROM migration_conversions WHERE image_id=? AND checksum=? AND slot='l' AND json_extract(asset,'$.sha256')=?")
    .all(item.id, row.checksum, old.sha256);
  const cached = candidates.find(record => fs.existsSync(record.path));
  const input = cached ? fs.readFileSync(cached.path) : await store.get(old.key);
  if (!input || sha(input) !== old.sha256) throw new Error('Source JPEG validation failed');
  const inputMeta = await sharp(input).metadata();
  if (inputMeta.format !== 'jpeg' || inputMeta.width !== old.width || inputMeta.height !== old.height) throw new Error('Source JPEG validation failed');
  const bytes = await sharp(input).webp({quality:75,effort:4}).toBuffer();
  const meta = await sharp(bytes).metadata();
  if (meta.format !== 'webp' || meta.width !== old.width || meta.height !== old.height) throw new Error('Output validation failed');
  const asset = {...old,...imageAssetLocation(item.id,row.checksum,BATCH_PROFILE,'l',previous.source.urls?.l || item.sources.l),sha256:sha(bytes),bytes:bytes.length,inputBytes:input.length,quality:75,contentType:'image/webp'};
  const output = path.join(dir,'outputs',`${item.id}-${row.checksum}-r${row.serial}-l.webp`);
  fs.writeFileSync(output,bytes);
  db.prepare('INSERT OR REPLACE INTO migration_conversions VALUES(?,?,?,?,?,?)').run(
    `${item.id}:${row.checksum}:l:${BATCH_PROFILE}:r${row.serial}`,item.id,row.checksum,'l',JSON.stringify(asset),output);
  storageGuard?.reserve(bytes.length + 16*1024);
  await store.put(asset.key, bytes, 'image/webp');
  const verified = await store.get(asset.key);
  if (!verified || sha(verified) !== asset.sha256) throw new Error('R2 verification failed');
  const fresh = (await api('/api/v2/image/' + item.id.slice(2),true,
    {_filter:'ImageKey,ArchivedMD5,Serial,LastUpdated'})).body.Response.Image;
  if (fresh.ArchivedMD5 !== row.checksum || fresh.Serial !== row.serial) throw new Error('Source changed during preparation');
  const backup = path.join(dir,'large-upgrade-backups');fs.mkdirSync(backup,{recursive:true});
  const backupPath = path.join(backup,`${item.id}-${row.checksum}-r${row.serial}.json`);
  if (!fs.existsSync(backupPath)) fs.writeFileSync(backupPath,raw,{flag:'wx'});
  assets.l = asset;
  const pointer = {...previous,active:{...previous.active,serial:row.serial,profile:BATCH_PROFILE,assets},updatedAt:now()};
  await store.put(key,Buffer.from(JSON.stringify(pointer)));
  const active = JSON.parse((await store.get(key)).toString());
  if (!currentImageReady(active) || active.active.assets.l.sha256 !== asset.sha256) throw new Error('R2 verification failed');
  // The transport independently verifies the active replacement before deletion.
  // Keep the row on the old checkpoint until retirement succeeds, so retries
  // recover safely even if the process stops after publication.
  await store.deleteRetiredLarge(old.key);
  if (await store.get(old.key)) throw new Error('R2 verification failed');
  db.prepare("UPDATE migration_images SET state='ready',assets=?,last_error=NULL,updated_at=? WHERE image_id=?")
    .run(JSON.stringify(assets),now(),item.id);
  return true;
}
export async function runLargeWebpUpgrade({imageIds = null, limit = Infinity, concurrency = 4} = {}) {
  await assertLocalPublisherAllowed();
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4) throw new Error('Invalid batch concurrency');
  const plan = await namedImagePlan(root);
  const lockPath = path.join(dir,'batch.lock');
  const lock = acquirePublisherLock(lockPath,{kind:'large-webp-upgrade'});
  const report = {profile:BATCH_PROFILE,startedAt:now(),converted:0,failed:[],jpegBytes:0,webpBytes:0,cloudflareTransforms:0,netlifyFunctions:0};
  try {
    initialize(plan);
    storageGuard = imageStorageGuard((await cf.json('r2/metrics')).result);
    const members = new Map(plan.images.map(item=>[item.id,item]));
    const rows = db.prepare("SELECT * FROM migration_images WHERE state='ready' ORDER BY image_id").all()
      .filter(row=>members.has(row.image_id) && (!imageIds || imageIds.includes(row.image_id)) && JSON.parse(row.assets).l?.quality !== 75).slice(0,limit);
    let next=0;
    const worker=async()=>{while(next<rows.length){const row=rows[next++];
      if (stop) break;
      try {
        if (!await upgradeLarge(members.get(row.image_id),row)) throw new Error('Source changed during preparation');
        const assets = JSON.parse(db.prepare('SELECT assets FROM migration_images WHERE image_id=?').get(row.image_id).assets);
        report.converted++;report.jpegBytes+=JSON.parse(row.assets).l.bytes;report.webpBytes+=assets.l.bytes;
      } catch(error) {
        report.failed.push({imageId:row.image_id,reason:safeError(error)});
        if (/Free storage|HTTP 401/.test(error.message)) {stop=true;break;}
      }
      if ((report.converted+report.failed.length)%25===0) console.log(JSON.stringify({converted:report.converted,failed:report.failed.length}));
      fs.writeFileSync(path.join(dir,'large-upgrade-progress.json'),JSON.stringify({...report,updatedAt:now()},null,2)+'\n');
    }};
    await Promise.all(Array.from({length:concurrency},worker));
    progress(plan);
    report.completedAt=now();report.remaining=db.prepare("SELECT COUNT(*) AS n FROM migration_images WHERE state='ready' AND COALESCE(json_extract(assets,'$.l.quality'),0) != 75").get().n;
    fs.writeFileSync(path.join(dir,'large-upgrade-result.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report));return report;
  } finally {db?.close();db=null;storageGuard=null;fs.closeSync(lock);fs.unlinkSync(lockPath);}
}
async function prepare(item, plan) {
  const existing = db
    .prepare("SELECT * FROM migration_images WHERE image_id=?")
    .get(item.id);
  try {
  const registeredBytes=existing.checksum?await store.get('registry/'+item.id+'.json'):null;
  const registered=registeredBytes?JSON.parse(registeredBytes.toString()):null;
  const reusable=await physicalRegisteredAssets(registered);
  if (existing.state === "ready") {
    if (JSON.parse(existing.assets || '{}').l?.quality === 75) {
      if(Object.keys(reusable).length===5)return;
    }
    if (await upgradeLarge(item, existing)) return;
  }
  db.prepare(
    "UPDATE migration_images SET state='running',attempts=attempts+1,last_error=NULL,updated_at=? WHERE image_id=?",
  ).run(now(), item.id);
    const { image, details } = await metadata(item.id);
    const checksum = image.ArchivedMD5,
      assets = {},
      urls = {};
    const sources = await displaySources(item, image, details);
    if (Object.values(sources).some(source => source.Watermarked === true)) throw new Error('Source derivative is watermarked');
    const downloaded = new Map();
    for (const slot of slots) {
      let source = sources[slot];
      if (source.Watermarked === true) throw new Error('Source derivative is watermarked');
      urls[slot] = source.Url;
      if(reusable[slot]&&registered.source.checksum===checksum&&registered.source.serial===image.Serial){
        assets[slot]=reusable[slot];continue;
      }
      const id = `${item.id}:${checksum}:${slot}:${BATCH_PROFILE}:r${image.Serial}`;
      const cached = db
        .prepare("SELECT * FROM migration_conversions WHERE id=?")
        .get(id);
      let bytes, asset;
      if (cached && fs.existsSync(cached.path)) {
        bytes = fs.readFileSync(cached.path);
        asset = JSON.parse(cached.asset);
        if (sha(bytes) !== asset.sha256)
          throw new Error("Output validation failed");
      } else {
        let input = downloaded.get(source.Url);
        if (input) {
          const reused = await sharp(input).metadata();
          if (reused.format !== 'jpeg' || reused.width !== source.Width || reused.height !== source.Height)
            input = null; // Shared capped-size URLs still require confirmation for this slot.
        }
        if (!input) {
          try {
            input = await jpeg(
              source.Url,
              source.Width,
              source.Height,
              item.id,
            );
          } catch (error) {
            if (!error.dimensionMismatch) throw error;
            // Gallery changes can briefly leave rounded/stale size-list
            // dimensions. Require fresh API confirmation, never resize the
            // input or relax validation to accept an unexplained mismatch.
            const designator = mappedDesignator(item,slot);
            const field = designator === 'X2' ? 'ImageSizeX2Large' : sizeNames[designator];
            source = (await api(image.Uri + '!' + field.slice('Image'.length).toLowerCase())).body.Response[field];
            if (!source?.Url) throw new Error('Missing mapped display size');
            if (source.Watermarked !== false) throw new Error('Clean source derivative not confirmed');
            urls[slot] = source.Url;
            input = await jpeg(
              source.Url,
              source.Width,
              source.Height,
              item.id,
              {...error,watermarked:source.Watermarked},
            );
            const actual = await sharp(input).metadata();
            if(actual.width!==source.Width || actual.height!==source.Height)
              source={...source,apiNominalDimensions:{width:source.Width,height:source.Height},Width:actual.width,Height:actual.height};
          }
          downloaded.set(source.Url, input);
        }
        const quality = slot === "s" ? 60 : slot === "m" ? 50 : slot === 'l' ? 75 : null;
        bytes = quality
          ? await sharp(input).webp({ quality, effort: 4 }).toBuffer()
          : input;
        const output = await sharp(bytes).metadata();
        const extension = quality ? "webp" : "jpg";
        if (
          output.format !== (quality ? "webp" : "jpeg") ||
          output.width !== source.Width ||
          output.height !== source.Height
        )
          throw new Error("Output validation failed");
        asset = {
          ...imageAssetLocation(item.id,checksum,BATCH_PROFILE,slot,source.Url),
          sha256: sha(bytes),
          width: source.Width,
          height: source.Height,
          bytes: bytes.length,
          inputBytes: input.length,
          ...(source.apiNominalDimensions?{apiNominalDimensions:source.apiNominalDimensions}:{}),
          ...(quality ? { quality } : {}),
          contentType: quality ? "image/webp" : "image/jpeg",
          watermarked: source.Watermarked === true,
        };
        const file = path.join(
          dir,
          "outputs",
          `${item.id}-${checksum}-r${image.Serial}-${slot}.${extension}`,
        );
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, bytes);
        db.prepare(
          "INSERT OR REPLACE INTO migration_conversions VALUES(?,?,?,?,?,?)",
        ).run(id, item.id, checksum, slot, JSON.stringify(asset), file);
      }
      storageGuard?.reserve(bytes.length + 1024);
      await cloudLocalSession?.assert();
      await store.put(
        asset.key,
        bytes,
        asset.contentType,
      );
      const verify = await store.get(asset.key);
      if (!verify || sha(verify) !== asset.sha256)
        throw new Error("R2 verification failed");
      assets[slot] = asset;
    }
    const current = (
      await api("/api/v2/image/" + item.id.slice(2), true, {
        _filter: "ImageKey,ArchivedMD5,Serial,LastUpdated",
      })
    ).body.Response.Image;
    if (current.ArchivedMD5 !== checksum || current.Serial !== image.Serial)
      throw new Error("Source changed during preparation");
    urls.src = urls.xl;
    const registry = {
      imageId: item.id,
      source: {
        checksum,
        serial: image.Serial,
        lastUpdated: image.LastUpdated,
        urls,
      },
      active: {
        checksum,
        serial: image.Serial,
        profile: BATCH_PROFILE,
        assets,
      },
      galleries: item.galleries,
      updatedAt: now(),
    };
    storageGuard?.reserve(16 * 1024);
    await cloudLocalSession?.assert();
    await store.put(
      "registry/" + item.id + ".json",
      Buffer.from(JSON.stringify(registry)),
    );
    const pointer = JSON.parse(
      (await store.get("registry/" + item.id + ".json")).toString(),
    );
    if (!currentImageReady(pointer) || pointer.active.serial !== image.Serial ||
        !slots.every(slot=>pointer.active.assets[slot].sha256 === assets[slot].sha256))
      throw new Error("R2 verification failed");
    const retired = JSON.parse(existing.assets || '{}').l;
    if (existing.checksum === checksum && retired?.key?.endsWith(`/${LEGACY_IMAGE_PROFILE}/l.jpg`))
      await store.deleteRetiredLarge(retired.key);
    db.prepare(
      "UPDATE migration_images SET state='ready',checksum=?,serial=?,last_updated=?,assets=?,updated_at=? WHERE image_id=?",
    ).run(
      checksum,
      image.Serial,
      image.LastUpdated,
      JSON.stringify(assets),
      now(),
      item.id,
    );
  } catch (e) {
    db.prepare(
      "UPDATE migration_images SET state='failed',last_error=?,updated_at=? WHERE image_id=?",
    ).run(safeError(e), now(), item.id);
    console.log("RETRY " + item.id + ": " + safeError(e));
  }
  const status = progress(plan);
  if (status.ready % 10 === 0 || status.failed)
    console.log(JSON.stringify(status));
}
async function main() {
  const plan = await (process.argv.includes('--named') ? namedImagePlan(root, {approvedBatch:true}) : wildWestPlan(root));
  fs.writeFileSync(
    path.join(dir, "plan.json"),
    JSON.stringify(plan, null, 2) + "\n",
  );
  if (process.argv.includes("--plan")) {
    console.log(
      JSON.stringify(
        {
          galleries: plan.galleries,
          imageCount: plan.imageCount,
          displayFiles: plan.displayFiles,
          slots,
          conversions: plan.conversions,
          cloudflareTransforms: 0,
        },
        null,
        2,
      ),
    );
    return;
  }
  if (!process.argv.includes("--run")) throw new Error("Use --plan or --run");
  await assertLocalPublisherAllowed();
  const lockFile = path.join(dir, "batch.lock");
  const lock = acquirePublisherLock(lockFile, {scope:plan.scope});
  try {
    initialize(plan, true);
    storageGuard = imageStorageGuard((await cf.json('r2/metrics')).result);
    if (!fs.existsSync(path.join(dir, "stage.json"))) {
      const buckets = (await cf.json("r2/buckets")).result.buckets;
      if (!buckets.some((b) => b.name === bucket))
        await cf.json("r2/buckets", "POST", { name: bucket });
    }
    console.log("START " + JSON.stringify(progress(plan)));
    const retryHeld = process.argv.includes('--retry-held');
    if (retryHeld && !process.argv.includes('--named')) throw new Error('Held retry requires named scope');
    const baselineFile=path.join(dir,'watermark-retry-baseline.json');
    const heldIds = retryHeld ? new Set([...db.prepare("SELECT image_id FROM migration_images WHERE state='failed' AND last_error='Source derivative is watermarked'").all(),...(fs.existsSync(baselineFile) ? JSON.parse(fs.readFileSync(baselineFile)).held : [])].map(row=>row.image_id)) : null;
    const workItems = retryHeld ? plan.images.filter(item=>heldIds.has(item.id)&&db.prepare('SELECT state FROM migration_images WHERE image_id=?').get(item.id).state!=='ready') : plan.images;
    if (retryHeld) fs.writeFileSync(path.join(dir,'watermark-retry-work.json'),JSON.stringify({startedAt:now(),images:workItems.map(item=>item.id)},null,2)+'\n');
    const limitIndex = process.argv.indexOf("--limit");
    const limit =
      limitIndex < 0
        ? workItems.length
        : Number(process.argv[limitIndex + 1]);
    if (!Number.isInteger(limit) || limit < (workItems.length ? 1 : 0) || limit > workItems.length)
      throw new Error("Invalid batch limit");
    const concurrencyIndex = process.argv.indexOf("--concurrency");
    const concurrency =
      concurrencyIndex < 0 ? 2 : Number(process.argv[concurrencyIndex + 1]);
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4)
      throw new Error("Invalid batch concurrency");
    let next = 0;
    const worker = async () => {
      while (!stop && next < limit) {
        const item = workItems[next++];
        await prepare(item, plan);
        const failure=db.prepare('SELECT last_error FROM migration_images WHERE image_id=?').get(item.id)?.last_error;
        if (failure==='API HTTP 401'||failure==='Cloudflare HTTP 401'||failure==='Free storage guard reached') {stop=true;process.exitCode=1;break;}
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    if (!stop) {
      const failed = new Set(
        db
          .prepare(retryHeld ? "SELECT image_id FROM migration_images WHERE state='failed' AND last_error!='Source derivative is watermarked'" : "SELECT image_id FROM migration_images WHERE state='failed'")
          .all()
          .map((i) => i.image_id),
      );
      const retry = workItems.slice(0, limit).filter((i) => failed.has(i.id));
      if (retry.length)
        console.log(
          "RETRY PASS " +
            retry.length +
            " incomplete images; verified files will be reused",
        );
      for (const item of retry) {
        if (stop) break;
        await prepare(item, plan);
      }
    }
    const result = progress(plan);
    console.log("FINISH " + JSON.stringify(result));
    fs.writeFileSync(
      path.join(dir, "summary.json"),
      JSON.stringify(result, null, 2) + "\n",
    );
    if (result.failed) process.exitCode = 2;
  } finally {
    db?.close();
    fs.closeSync(lock);
    fs.unlinkSync(lockFile);
  }
}
export async function runGalleryImageJob(gallery, kind = "scan", imageId = null, options = {}) {
  const plan = await namedImagePlan(root,{includePictureShows:gallery==='Other/Show/Narrative-Western-Art-V1'});
  if (!['scan', 'batch', 'acquire'].includes(kind)) throw new Error('Unknown image job');
  if (!plan.galleries.some((g) => g.id === gallery))
    throw new Error("Gallery is outside the approved scope");
  if (kind === 'acquire' && !plan.images.some(i => i.id === imageId && i.galleries.includes(gallery))) throw new Error('Image is outside the approved scope');
  const concurrency=options.concurrency??1;
  if(!Number.isInteger(concurrency)||concurrency<1||concurrency>4)throw Error('Invalid batch concurrency');
  if(options.imageIds&&!Array.isArray(options.imageIds))throw Error('Invalid image selection');
  const selected=options.imageIds?new Set(options.imageIds):null;
  if(selected&&[...selected].some(id=>!plan.images.some(i=>i.id===id&&i.galleries.includes(gallery))))throw Error('Image is outside the approved scope');
  await assertLocalPublisherAllowed(options.localManual===true);
  const galleryLockPath = path.join(dir, "batch.lock");
  let galleryLock;
  try{galleryLock=acquirePublisherLock(galleryLockPath,{kind,gallery,imageId});}
  catch(error){await cloudLocalSession?.release();cloudLocalSession=null;throw error;}
  const result = { checked: 0, changed: 0, failed: 0, errors: [] };
  try {
    initialize(plan);
    storageGuard = imageStorageGuard((await cf.json('r2/metrics')).result);
    let halted=false;
    const workItems=plan.images.filter(i=>i.galleries.includes(gallery)&&(kind!=='acquire'||i.id===imageId)&&(!selected||selected.has(i.id)));
    const processItem=async item=>{
      await cloudLocalSession?.assert();
      let row = db
        .prepare("SELECT * FROM migration_images WHERE image_id=?")
        .get(item.id);
      if(cloudLocalSession){
        const remote=await store.get('registry/'+item.id+'.json');const pointer=remote?JSON.parse(remote.toString()):null;
        if(currentImageReady(pointer)){
          db.prepare("UPDATE migration_images SET state='ready',checksum=?,serial=?,last_updated=?,assets=?,last_error=NULL,updated_at=? WHERE image_id=?").run(pointer.source.checksum,pointer.source.serial,pointer.source.lastUpdated,JSON.stringify(pointer.active.assets),now(),item.id);
          row=db.prepare('SELECT * FROM migration_images WHERE image_id=?').get(item.id);
        }else if(row.state==='ready'){db.prepare("UPDATE migration_images SET state='queued' WHERE image_id=?").run(item.id);row={...row,state:'queued'};}
      }
      if (kind === "scan") {
        if (row.state !== "ready") return;
        result.checked++;
        const image = (
          await api("/api/v2/image/" + item.id.slice(2), true, {
            _filter: "ImageKey,ArchivedMD5,Serial,LastUpdated",
          })
        ).body.Response.Image;
        if (!/^[a-f0-9]{32}$/.test(image.ArchivedMD5 || "")) {
          result.failed++;
          return;
        }
        if (image.ArchivedMD5 === row.checksum && image.Serial === row.serial)
          return;
        result.changed++;
        // Preserve the published source/active pair until prepare verifies and
        // promotes the complete replacement. A failed scan keeps old pixels.
        db.prepare(
          "UPDATE migration_images SET state='queued' WHERE image_id=?",
        ).run(item.id);
      } else if (row.state === "ready") {
        const pointer = await store.get('registry/' + item.id + '.json');
        if (pointer && await physicallyReady(JSON.parse(pointer.toString()))) return;
        // A missing/invalid remote registry must not be hidden by an old local
        // ready checkpoint. Verified local files can repopulate the generation.
        db.prepare("UPDATE migration_images SET state='queued' WHERE image_id=?").run(item.id);
      }
      if (kind !== 'scan') result.checked++;
      await prepare(item, plan);
      const prepared = db.prepare('SELECT state,last_error FROM migration_images WHERE image_id=?').get(item.id);
      if (prepared.state !== 'ready') {
        result.failed++;
        if (result.errors.length < 20) result.errors.push({ imageId: item.id, reason: prepared.last_error });
      } else if (kind !== 'scan') result.changed++;
      if (db.prepare('SELECT last_error FROM migration_images WHERE image_id=?').get(item.id)?.last_error === 'Free storage guard reached') halted=true;
    };
    let next=0;
    const worker=async()=>{while(!halted&&next<workItems.length)await processItem(workItems[next++]);};
    await Promise.all(Array.from({length:concurrency},worker));
    progress(plan);
    const syncedIds=workItems.map(image=>image.id);
    const syncFailures=Object.fromEntries(db.prepare("SELECT image_id,last_error FROM migration_images WHERE state='failed'").all().filter(row=>syncedIds.includes(row.image_id)).map(row=>[row.image_id,row.last_error]));
    await cloudLocalSession?.sync(syncedIds,syncFailures);
    return result;
  } finally {
    db?.close();
    db = null;
    storageGuard = null;
    fs.closeSync(galleryLock);
    fs.unlinkSync(galleryLockPath);
    await cloudLocalSession?.release();cloudLocalSession=null;
  }
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((e) => {
    console.error(
      e.code === "EEXIST"
        ? "A batch publisher is already locked; inspect it before restarting."
        : safeError(e),
    );
    process.exitCode = 1;
  });
