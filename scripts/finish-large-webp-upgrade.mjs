// Final local inventory check; the publisher already read back every uploaded
// object, active pointer, and retired-object deletion before checkpointing.
import fs from 'node:fs';import assert from 'node:assert/strict';import crypto from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {spawnSync} from 'node:child_process';
import {IMAGE_PROFILE,validImageAsset} from '../cloudflare-worker/src/images/profiles.js';
if(fs.existsSync('tmp/image-migration/batch.lock'))throw Error('Wait until the image publisher has finished');
const db=new DatabaseSync('tmp/image-migration/registry.sqlite',{readOnly:true});
const report={checkedAt:new Date().toISOString(),profile:IMAGE_PROFILE,converted:0,held:0,largeJpegBytes:0,largeWebpBytes:0,unchangedSlots:['s','m','xl','x2'],cloudflareTransforms:0,netlifyFunctionsForConversion:0,productionEnabled:false};
try{
 for(const row of db.prepare('SELECT * FROM migration_images').all()){
  if(row.state!=='ready'){assert.equal(row.last_error,'Source derivative is watermarked');report.held++;continue;}
  const assets=JSON.parse(row.assets),backup=JSON.parse(fs.readFileSync(`tmp/image-migration/large-upgrade-backups/${row.image_id}-${row.checksum}-r${row.serial}.json`));
  assert.equal(assets.l.quality,75);assert.equal(assets.l.contentType,'image/webp');assert.equal(assets.l.watermarked,false);
  for(const slot of ['s','m','l','xl','x2'])assert.ok(validImageAsset(assets[slot],row.image_id,row.checksum,slot,IMAGE_PROFILE));
  for(const slot of report.unchangedSlots)assert.deepEqual(assets[slot],backup.active.assets[slot]);
  assert.equal(assets.l.width,backup.active.assets.l.width);assert.equal(assets.l.height,backup.active.assets.l.height);
  const record=db.prepare("SELECT path FROM migration_conversions WHERE image_id=? AND checksum=? AND slot='l' AND json_extract(asset,'$.sha256')=?").get(row.image_id,row.checksum,assets.l.sha256);
  assert.ok(record);assert.equal(crypto.createHash('sha256').update(fs.readFileSync(record.path)).digest('hex'),assets.l.sha256);
  report.converted++;report.largeJpegBytes+=backup.active.assets.l.bytes;report.largeWebpBytes+=assets.l.bytes;
 }
 report.savedBytes=report.largeJpegBytes-report.largeWebpBytes;report.savedPercent=100*report.savedBytes/report.largeJpegBytes;
 assert.equal(report.converted,2783);assert.equal(report.held,396);
}finally{db.close();}
const exported=spawnSync(process.execPath,['scripts/export-image-delivery-ready.mjs'],{windowsHide:true,encoding:'utf8'});assert.equal(exported.status,0,'Readiness export failed');
const readiness=JSON.parse(fs.readFileSync('src/data/imageDeliveryReady.json'));assert.equal(readiness.enabled,false);assert.equal(readiness.acquisitionEnabled,false);
assert.ok(Object.values(readiness.images).every(image=>image.variants.l.format==='webp'&&image.variants.l.quality===75));
report.passed=true;fs.writeFileSync('docs/large-webp75-upgrade-result-2026-11-30.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
