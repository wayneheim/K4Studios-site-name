import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { createImageCloudflareClient } from "./lib/image-cloudflare-client.mjs";
const root = fileURLToPath(new URL("../", import.meta.url)),
  dir = path.join(root, "tmp/image-migration"),
  name = "k4-image-stage";
async function main() {
  const bundle = await build({
    entryPoints: [
      path.join(root, "cloudflare-worker/src/images/staging-worker.js"),
    ],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
  });
  const cf = createImageCloudflareClient(root),
    secretFile = path.join(dir, "stage-auth.json");
  const current = await cf.json("workers/scripts/" + name + "/settings");
  if (current.status !== 404 && !fs.existsSync(secretFile))
    throw Error("Stage exists without local ownership record");
  let token;
  if (fs.existsSync(secretFile))
    token = JSON.parse(fs.readFileSync(secretFile)).token;
  else {
    token = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretFile, JSON.stringify({ token }) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  }
  const form = new FormData();
  form.set(
    "metadata",
    new Blob(
      [
        JSON.stringify({
          main_module: "worker.js",
          compatibility_date: "2026-11-29",
          bindings: [
            {
              type: "r2_bucket",
              name: "IMAGE_REGISTRY",
              bucket_name: "k4-images",
            },
            { type: "secret_text", name: "IMAGE_STAGE_TOKEN", text: token },
            { type: "plain_text", name: "IMAGE_R2_ENABLED", text: "true" },
            { type: "plain_text", name: "IMAGE_R2_X2_ENABLED", text: "true" },
            { type: "plain_text", name: "ANALYTICS_ENABLED", text: "false" },
          ],
        }),
      ],
      { type: "application/json" },
    ),
  );
  form.set(
    "worker.js",
    new Blob([bundle.outputFiles[0].contents], {
      type: "application/javascript+module",
    }),
    "worker.js",
  );
  const r = await cf.request("workers/scripts/" + name, {
    method: "PUT",
    body: form,
  });
  const body = await r.json();
  if (!body.success) throw Error("Stage upload failed");
  await cf.json("workers/scripts/" + name + "/subdomain", "POST", {
    enabled: true,
    previews_enabled: false,
  });
  const sub = (await cf.json("workers/subdomain")).result.subdomain;
  const deployment = (await cf.json("workers/scripts/" + name + "/deployments"))
    .result;
  const info = {
    origin: `https://${name}.${sub}.workers.dev`,
    versions: deployment.deployments?.[0]?.versions,
    productionRoutesChanged: false,
    deployedAt: new Date().toISOString(),
  };
  fs.writeFileSync(
    path.join(dir, "stage.json"),
    JSON.stringify(info, null, 2) + "\n",
  );
  console.log(JSON.stringify(info, null, 2));
}
main().catch(() => {
  console.error(
    "Image stage deployment failed; provider responses and credentials suppressed.",
  );
  process.exitCode = 1;
});
