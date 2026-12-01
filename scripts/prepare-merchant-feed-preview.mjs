// Isolated local build checkout. This script never publishes a site or a feed.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const target = path.join(root, 'tmp/merchant-feed-flip-preview');
if (fs.existsSync(target)) throw Error('Preview checkout already exists; reuse it explicitly instead of overwriting a previous build.');
fs.mkdirSync(target, { recursive: true });
const omitted = new Set(['node_modules','.git','.wrangler','tmp','local-backups']);
const filter = filename => !path.relative(root, filename).split(path.sep).some(part => omitted.has(part) || part.startsWith('.env') || part.startsWith('.dev.vars'));
for (const directory of ['src','public','scripts','netlify','docs/merchant-feed-flip-2026-11-30']) {
  fs.cpSync(path.join(root,directory),path.join(target,directory),{recursive:true,filter});
}
for (const filename of ['package.json','package-lock.json','astro.config.mjs','tailwind.config.js','tsconfig.json','.gitignore']) fs.copyFileSync(path.join(root,filename),path.join(target,filename));
const copy = spawnSync('robocopy',[path.join(root,'node_modules'),path.join(target,'node_modules'),'/E','/MT:16','/XJ','/NFL','/NDL','/NP','/NJH','/NJS','/R:1','/W:1'],{windowsHide:true,stdio:'ignore'});
if (copy.error || copy.status >= 8) throw Error('Dependency copy failed');
fs.mkdirSync(path.join(target,'.netlify'));
fs.writeFileSync(path.join(target,'.netlify/state.json'),JSON.stringify({siteId:'0849dde2-1b6e-4016-b0f4-1d609f1b8283'}));
const config=fs.readFileSync(path.join(root,'netlify.toml'),'utf8').replace('[build]', '[build]\n  base = '+JSON.stringify(target.replaceAll('\\','/'))+'\n  publish = "dist"');
fs.writeFileSync(path.join(target,'netlify.toml'),config);
fs.writeFileSync('tmp/merchant-feed-preview-checkout.json',JSON.stringify({path:target,createdAt:new Date().toISOString(),publicFeedChanged:false,productionPublished:false},null,2)+'\n');
console.log(JSON.stringify({path:target,readyForLocalBuild:true}));
