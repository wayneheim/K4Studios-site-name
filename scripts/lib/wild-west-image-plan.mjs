import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export { IMAGE_PROFILE as BATCH_PROFILE } from '../../cloudflare-worker/src/images/profiles.js';
import { IMAGE_PROFILE as BATCH_PROFILE } from '../../cloudflare-worker/src/images/profiles.js';
export const APPROVED_MAX_IMAGES = 789;
export async function wildWestPlan(root) {
  const base = path.join(
    root,
    "src/data/Galleries/Painterly-Fine-Art-Photography/Facing-History",
  );
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, "public/image-manifest.json"), "utf8"),
  );
  const files = [];
  function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) walk(file);
      else if (
        e.name.endsWith(".mjs") &&
        !/[-_ ](copy|bak|backup|old)/i.test(e.name)
      )
        files.push(file);
    }
  }
  // The previously counted 789 includes portraits plus the Wild-West subtree.
  for (const name of ["Wild-West", "Western-Cowboy-Portraits"])
    walk(path.join(base, name));
  const images = new Map(),
    galleries = [];
  for (const filename of files.sort()) {
    const mod = await import(pathToFileURL(filename));
    const gallery = path
      .relative(path.join(root, "src/data"), filename)
      .replace(/\\/g, "/")
      .replace(/\.mjs$/, "");
    const label = gallery.split("/Facing-History/")[1].replaceAll("/", " / ");
    let count = 0;
    for (const row of mod.galleryData || []) {
      if (
        !["show", "normal"].includes(String(row.visibility).toLowerCase()) ||
        !/^i-[A-Za-z0-9]+$/.test(row.id) ||
        !manifest[row.id]
      )
        continue;
      const stored = manifest[row.id];
      const item = images.get(row.id) || {
        id: row.id,
        galleries: [],
        sources: { ...stored, xl: stored.xl || stored.src || stored.l },
      };
      if (!item.galleries.includes(gallery)) item.galleries.push(gallery);
      images.set(row.id, item);
      count++;
    }
    galleries.push({ id: gallery, label, images: count });
  }
  if (images.size > APPROVED_MAX_IMAGES)
    throw new Error("Gallery scope exceeds the approved 789-image batch");
  for (const image of images.values())
    for (const slot of ["s", "m", "l", "xl"]) {
      const url = new URL(image.sources[slot], "https://photos.smugmug.com");
      if (
        url.protocol !== "https:" ||
        url.hostname !== "photos.smugmug.com" ||
        !url.pathname.includes("/" + image.id + "/") ||
        !/\/(S|M|L|XL)\//.test(url.pathname)
      )
        throw new Error("Invalid display source in plan");
    }
  return {
    profile: BATCH_PROFILE,
    scope: "wild-west-and-cowboy-portraits",
    galleries,
    images: [...images.values()],
    imageCount: images.size,
    displayFiles: images.size * 5,
    slots: ["s", "m", "l", "xl", "x2"],
    conversions: images.size * 3,
    cloudflareTransforms: 0,
  };
}
