import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { namedImagePlan } from './lib/named-image-plan.mjs';
const root = fileURLToPath(new URL("../", import.meta.url));
const db = new DatabaseSync(
  path.join(root, "tmp/image-migration/registry.sqlite"),
  { readOnly: true },
);
try {
  const images = {};
  for (const row of db
    .prepare(
      "SELECT image_id,checksum,assets FROM migration_images WHERE state='ready'",
    )
    .all()) {
    const assets = JSON.parse(row.assets);
    const variants = {};
    if (
      !/^[a-f0-9]{32}$/.test(row.checksum) ||
      !["s", "m", "l", "xl", "x2"].every((slot) => assets[slot]?.sha256)
    )
      throw new Error("Incomplete image cannot be exported");
    for (const [slot, asset] of Object.entries(assets))
      variants[slot] = {
        width: asset.width,
        height: asset.height,
        format: asset.contentType === 'image/webp' ? 'webp' : 'jpeg',
        ...(asset.quality ? { quality: asset.quality } : {}),
      };
    images[row.image_id] = { checksum: row.checksum, variants };
  }
  const plan = await namedImagePlan(root);
  const galleries = plan.galleries.map(g => g.id);
  const eligibleImages = Object.fromEntries(plan.images.map(image => [image.id, image.galleries.map(g => galleries.indexOf(g))]));
  const output = {
    version: 1,
    enabled: process.argv.includes("--activate"),
    acquisitionEnabled: false,
    galleries,
    eligibleImages,
    updatedAt: new Date().toISOString(),
    images,
  };
  fs.writeFileSync(
    path.join(root, "src/data/imageDeliveryReady.json"),
    JSON.stringify(output, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      images: Object.keys(images).length,
      enabled: output.enabled,
      cloudflareTransforms: 0,
    }),
  );
} finally {
  db.close();
}
