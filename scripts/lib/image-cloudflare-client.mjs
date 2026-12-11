import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile);
const ACCOUNT = "c5ae1f4fcace74d8a47cae50fc60a198";
let refreshing;

export function createImageCloudflareClient(root, {apiToken} = {}) {
  const authFile = path.join(
    process.env.APPDATA || '',
    "xdg.config/.wrangler/config/default.toml",
  );
  const token = () => apiToken ||
    fs
      .readFileSync(authFile, "utf8")
      .match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1];
  async function refresh() {
    if (!refreshing) {
      const refreshEnv={...process.env};delete refreshEnv.CLOUDFLARE_API_TOKEN;
      refreshing = exec(
        process.execPath,
        [path.join(root, "node_modules/wrangler/bin/wrangler.js"), "whoami"],
        {
          cwd: root,
          env: refreshEnv,
          windowsHide: true,
          timeout: 60000,
        },
      ).finally(() => {
        refreshing = null;
      });
    }
    await refreshing;
  }
  async function request(suffix, options = {}, scope = `accounts/${ACCOUNT}`) {
    let refreshed = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = await fetch(
        `https://api.cloudflare.com/client/v4/${scope ? scope+'/' : ''}${suffix}`,
        {
          ...options,
          headers: { Authorization: `Bearer ${token()}`, ...options.headers },
          signal: AbortSignal.timeout(45000),
        },
      );
      if (r.status === 401 && !refreshed && !apiToken) {
        await r.body?.cancel();
        await refresh();
        refreshed = true;
        continue;
      }
      if ([429, 502, 503, 504].includes(r.status) && attempt < 3) {
        const delay = Math.min(
          30,
          Math.max(1, Number(r.headers.get("Retry-After")) || 2 ** attempt),
        );
        await r.body?.cancel();
        await new Promise((resolve) => setTimeout(resolve, delay * 1000));
        continue;
      }
      if (!r.ok && r.status !== 404) {
        await r.body?.cancel();
        throw new Error(`Cloudflare HTTP ${r.status}`);
      }
      return r;
    }
    throw new Error("Cloudflare retry limit");
  }
  async function json(suffix, method = "GET", body) {
    const r = await request(suffix, {
      method,
      ...(body
        ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const data = await r.json();
    if (!data.success && r.status !== 404)
      throw new Error("Cloudflare API operation failed");
    return { status: r.status, result: data.result };
  }
  function objects(bucket) {
    if (!/^k4-images(?:-pilot)?$/.test(bucket))
      throw new Error("Unexpected image bucket");
    const suffix = (key) =>
      `r2/buckets/${bucket}/objects/${key.split("/").map(encodeURIComponent).join("/")}`;
    async function objectRequest(key, options = {}) {
      const stageFile = path.join(root, "tmp/image-migration/stage.json");
      const secretFile = path.join(root, "tmp/image-migration/stage-auth.json");
      if (
        bucket !== "k4-images" ||
        !fs.existsSync(stageFile) ||
        !fs.existsSync(secretFile)
      )
        return request(suffix(key), options);
      const stage = JSON.parse(fs.readFileSync(stageFile)),
        credentials = JSON.parse(fs.readFileSync(secretFile));
      for (let attempt = 0; attempt < 5; attempt++) {
        const response = await fetch(
          stage.origin +
            "/objects/" +
            key.split("/").map(encodeURIComponent).join("/"),
          {
            ...options,
            headers: {
              Authorization: "Bearer " + credentials.token,
              ...options.headers,
            },
            signal: AbortSignal.timeout(45000),
          },
        );
        if ([429, 502, 503, 504].includes(response.status) && attempt < 4) {
          await response.body?.cancel();
          await new Promise((resolve) =>
            setTimeout(resolve, Math.min(30, 2 ** attempt) * 1000),
          );
          continue;
        }
        if (!response.ok && response.status !== 404) {
          await response.body?.cancel();
          throw new Error("Cloudflare HTTP " + response.status);
        }
        return response;
      }
      throw new Error("Native R2 transfer retry limit");
    }
    return {
      async deleteRetiredLarge(key) {
        if (bucket !== 'k4-images' || !/^display\/i-[A-Za-z0-9]+\/[a-f0-9]{32}\/webp-s60-m50-v1\/l\.jpg$/.test(key) ||
            !fs.existsSync(path.join(root,'tmp/image-migration/stage.json')) ||
            !fs.existsSync(path.join(root,'tmp/image-migration/stage-auth.json')))
          throw new Error('Deletion outside retired L scope');
        const response = await objectRequest(key, {method:'DELETE'});
        if (!response.ok) throw new Error('R2 retirement failed');
        await response.body?.cancel();
      },
      async get(key) {
        const r = await objectRequest(key);
        return r.status === 404 ? null : Buffer.from(await r.arrayBuffer());
      },
      async put(key, bytes, contentType = "application/json") {
        const r = await objectRequest(key, {
          method: "PUT",
          body: bytes,
          headers: {
            "Content-Type": contentType,
            "Cache-Control": "private, max-age=0",
          },
        });
        if (!r.ok) throw new Error(`R2 write HTTP ${r.status}`);
        await r.body?.cancel();
      },
    };
  }
  const zoneRequest=(zone,suffix,options={})=>{
    if(!/^[a-f0-9]{32}$/.test(zone))throw Error('Invalid zone');
    return request(suffix,options,`zones/${zone}`);
  };
  const graphql=async query=>{
    const r=await request('graphql',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query})},'');
    return r.json();
  };
  return { request, json, objects, zoneRequest, graphql };
}
