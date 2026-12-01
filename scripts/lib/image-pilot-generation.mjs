import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { PILOT_ID, PROFILE, SLOTS, SOURCE_NAMES, generationKey } from '../../cloudflare-worker/image-pilot/worker.js';

export const sha256 = buffer => crypto.createHash('sha256').update(buffer).digest('hex');

export async function prepareGeneration(snapshotDirectory, label, convert = (buffer, quality) => sharp(buffer).webp({ quality, effort: 4 }).toBuffer()) {
  if (!/^[a-zA-Z0-9_-]+$/.test(label)) throw new Error('Invalid snapshot label');
  const key = PILOT_ID.slice(2);
  const snapshot = JSON.parse(fs.readFileSync(path.join(snapshotDirectory, `${key}-${label}.json`), 'utf8'));
  if (snapshot.imageKey !== PILOT_ID || !snapshot.ownerVerified) throw new Error('Unverified source snapshot');
  const checksum = snapshot.freshness.ArchivedMD5;
  const prefix = generationKey(checksum);
  const inputs = {};
  // Validate all inputs before performing any conversion.
  for (const slot of SLOTS) {
    const name = SOURCE_NAMES[slot];
    const bytes = fs.readFileSync(path.join(snapshotDirectory, `${key}-${label}-${name}.jpg`));
    if (sha256(bytes) !== snapshot.downloads[name]?.sha256) throw new Error(`Snapshot integrity failed: ${slot}`);
    const metadata = await sharp(bytes).metadata();
    if (metadata.format !== 'jpeg' || metadata.width !== snapshot.ownerSizes[name]?.width || metadata.height !== snapshot.ownerSizes[name]?.height) throw new Error(`Snapshot dimensions failed: ${slot}`);
    inputs[slot] = { bytes, width: metadata.width, height: metadata.height };
  }
  const objects = {};
  const assets = {};
  for (const slot of SLOTS) {
    const quality = slot === 's' ? 60 : slot === 'm' ? 50 : null;
    const bytes = quality ? await convert(inputs[slot].bytes, quality) : inputs[slot].bytes;
    const metadata = await sharp(bytes).metadata();
    const format = quality ? 'webp' : 'jpeg';
    if (metadata.format !== format || metadata.width !== inputs[slot].width || metadata.height !== inputs[slot].height) throw new Error(`Output validation failed: ${slot}`);
    const extension = quality ? 'webp' : 'jpg';
    const objectKey = `${prefix}/${slot}.${extension}`;
    assets[slot] = { key: objectKey, sha256: sha256(bytes), bytes: bytes.length,
      width: metadata.width, height: metadata.height, contentType: quality ? 'image/webp' : 'image/jpeg',
      ...(quality ? { quality } : {}), inputBytes: inputs[slot].bytes.length };
    objects[slot] = bytes;
  }
  return { checksum, profile: PROFILE, assets, objects, serial: snapshot.freshness.Serial };
}

export async function stageGeneration(generation, store) {
  // No active registry pointer changes here. A partial upload remains unselected.
  for (const slot of SLOTS) {
    const asset = generation.assets[slot];
    await store.put(asset.key, generation.objects[slot], asset.contentType);
    const downloaded = await store.get(asset.key);
    if (!downloaded || sha256(downloaded) !== asset.sha256) throw new Error(`R2 read-back failed: ${slot}`);
  }
  const { objects, ...active } = generation;
  return active;
}

export async function promoteGeneration(active, store) {
  const key = `registry/${PILOT_ID}.json`;
  const current = JSON.parse((await store.get(key)).toString('utf8'));
  if (current.source.checksum !== active.checksum) throw new Error('Source changed while generation was prepared');
  for (const slot of SLOTS) {
    const bytes = await store.get(active.assets[slot].key);
    if (!bytes || sha256(bytes) !== active.assets[slot].sha256) throw new Error('Cannot promote incomplete generation');
  }
  // One private pilot publisher holds a process lock. The R2 pointer write is atomic.
  // Production multi-publisher promotion needs a conditional D1 update / equivalent CAS.
  await store.put(key, Buffer.from(JSON.stringify({ ...current, active })), 'application/json');
}
