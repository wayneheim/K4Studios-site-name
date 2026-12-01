import fs from "node:fs";
import crypto from 'node:crypto';
import { build } from "esbuild";
import { createImageCloudflareClient } from "./lib/image-cloudflare-client.mjs";

const name = "k4-image-preview";
try {
  const authFile = 'tmp/image-migration/preview-admin-auth.json';
  if (!fs.existsSync(authFile)) fs.writeFileSync(authFile, JSON.stringify({ username: 'admin', password: crypto.randomBytes(24).toString('base64url') }) + '\n', {flag:'wx',mode:0o600});
  const admin = JSON.parse(fs.readFileSync(authFile));
  const bundle = await build({ entryPoints: ["cloudflare-worker/src/images/preview-worker.js"], bundle: true, write: false, format: "esm", platform: "browser", target: "es2022" });
  const cf = createImageCloudflareClient(process.cwd());
  const form = new FormData();
  form.set("metadata", new Blob([JSON.stringify({
    main_module: "worker.js", compatibility_date: "2026-11-29",
    bindings: [{ type: "r2_bucket", name: "IMAGE_REGISTRY", bucket_name: "k4-images" },
      { type: 'secret_text', name: 'IMAGE_PREVIEW_ADMIN_PASSWORD', text: admin.password },
      { type: 'plain_text', name: 'IMAGE_ACQUISITION_ENABLED', text: 'true' },
      { type: 'plain_text', name: 'IMAGE_VIEW_ORIGINS', text: 'https://image-r2-test-20261130--k4studios.netlify.app' }],
  })], { type: "application/json" }));
  form.set("worker.js", new Blob([bundle.outputFiles[0].contents], { type: "application/javascript+module" }), "worker.js");
  const response = await cf.request("workers/scripts/" + name, { method: "PUT", body: form });
  if (!(await response.json()).success) throw Error("Upload failed");
  await cf.json("workers/scripts/" + name + "/subdomain", "POST", { enabled: true, previews_enabled: false });
  const subdomain = (await cf.json("workers/subdomain")).result.subdomain;
  const deployments = (await cf.json("workers/scripts/" + name + "/deployments")).result;
  const result = { origin: `https://${name}.${subdomain}.workers.dev`, versions: deployments.deployments?.[0]?.versions, productionRoutesChanged: false, publicX2Enabled: false, deployedAt: new Date().toISOString() };
  fs.writeFileSync("tmp/image-migration/public-preview.json", JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result, null, 2));
} catch {
  console.error("Image preview deployment failed; credentials and provider responses suppressed.");
  process.exitCode = 1;
}
