import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {spawnSync} from 'node:child_process';
import {IMAGE_PROFILE,IMAGE_SLOTS,validImageAsset} from '../cloudflare-worker/src/images/profiles.js';
if(fs.existsSync('tmp/image-migration/batch.lock'))throw Error('Publisher is still active');
const baseline=JSON.parse(fs.readFileSync('tmp/image-migration/watermark-retry-baseline.json')),heldIds=new Set(baseline.held.map(row=>row.image_id));
const db=new DatabaseSync('tmp/image-migration/registry.sqlite',{readOnly:true});
const result={checkedAt:new Date().toISOString(),originalHeld:heldIds.size,newlyReady:0,stillWatermarked:[],otherErrors:[],totalReady:0,profile:IMAGE_PROFILE,cloudflareTransforms:0,netlifyFunctionsForConversion:0,productionChanged:false};
try{for(const row of db.prepare('SELECT * FROM migration_images').all()){
 if(row.state==='ready')result.totalReady++;
 if(!heldIds.has(row.image_id))continue;
 if(row.state!=='ready'){
  const issue={imageId:row.image_id,galleries:JSON.parse(row.galleries),reason:row.last_error};
  (row.last_error==='Source derivative is watermarked'?result.stillWatermarked:result.otherErrors).push(issue);continue;
 }
 const assets=JSON.parse(row.assets);
 for(const slot of IMAGE_SLOTS){const asset=assets[slot];assert.ok(validImageAsset(asset,row.image_id,row.checksum,slot,IMAGE_PROFILE));assert.equal(asset.watermarked,false);
  const record=db.prepare("SELECT path FROM migration_conversions WHERE image_id=? AND checksum=? AND slot=? AND json_extract(asset,'$.sha256')=?").get(row.image_id,row.checksum,slot,asset.sha256);assert.ok(record);assert.equal(crypto.createHash('sha256').update(fs.readFileSync(record.path)).digest('hex'),asset.sha256);
  assert.equal(asset.contentType,['s','m','l'].includes(slot)?'image/webp':'image/jpeg');
 }
 assert.equal(assets.s.quality,60);assert.equal(assets.m.quality,50);assert.equal(assets.l.quality,75);result.newlyReady++;
}}finally{db.close();}
const exported=spawnSync(process.execPath,['scripts/export-image-delivery-ready.mjs'],{windowsHide:true,encoding:'utf8'});assert.equal(exported.status,0);
const readiness=JSON.parse(fs.readFileSync('src/data/imageDeliveryReady.json'));assert.equal(readiness.enabled,false);assert.equal(readiness.acquisitionEnabled,false);
result.passed=result.otherErrors.length===0;fs.writeFileSync('docs/watermark-retry-result-2026-11-30.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({...result,stillWatermarked:result.stillWatermarked.length}));if(!result.passed)process.exitCode=2;
