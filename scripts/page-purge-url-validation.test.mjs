import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';

test('page purge accepts only bounded public collection queries and keeps protected paths and arbitrary queries blocked',()=>{
 const workspace=process.cwd(),temporary=path.resolve('tmp');fs.mkdirSync(temporary,{recursive:true});const directory=fs.mkdtempSync(path.join(temporary,'page-purge-validation-'));
 const validate=urls=>{const file=path.join(directory,'urls.txt');fs.writeFileSync(file,urls.join('\n'));return spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File','scripts/purge-public-page-cache.ps1','-UrlListFile',path.relative(workspace,file),'-ValidateOnly'],{encoding:'utf8',windowsHide:true});};
 try{
  const good=validate(['https://www.k4studios.com/Galleries/Test/all?theme=humor&view=grid','https://www.k4studios.com/Galleries/Test/all?view=grid','https://www.k4studios.com/Galleries/Test/all/themes/__empty/']);assert.equal(good.status,0,good.stderr);assert.match(good.stdout,/no credential read or purge performed/);
  for(const url of ['https://external.example/Galleries/Test/all?theme=humor','https://www.k4studios.com/.netlify/functions/x','https://www.k4studios.com/api/test/all?theme=humor','https://www.k4studios.com/Galleries/Test/all?unknown=value','https://www.k4studios.com/Galleries/Test/all?theme=humor&theme=horses','https://www.k4studios.com/Galleries/Test/all?theme=..%2Fadmin','https://www.k4studios.com/Galleries/Test?theme=humor'])assert.notEqual(validate([url]).status,0,url);
 }finally{assert.ok(directory.startsWith(temporary+path.sep));fs.rmSync(directory,{recursive:true,force:true});}
});

test('post-purge warming receives only the URLs in confirmed batches', () => {
 const temporary = path.resolve('tmp');
 fs.mkdirSync(temporary, { recursive: true });
 const directory = fs.mkdtempSync(path.join(temporary, 'post-purge-warm-'));
 const scripts = path.join(directory, 'scripts');
 const netlify = path.join(directory, '.netlify');
 fs.mkdirSync(scripts);
 fs.mkdirSync(netlify);
 const files = {
  script: path.join(scripts, 'purge-public-page-cache.ps1'),
  warmer: path.join(scripts, 'warm-purged-pages.ps1'),
  credential: path.join(netlify, 'cloudflare-cache-purge-token.dpapi'),
  urls: path.join(directory, 'urls.txt'),
  report: path.join(netlify, 'public-page-cache-purge.json'),
 };
 const urls = ['https://www.k4studios.com/', ...Array.from({ length: 30 }, (_, index) => `https://www.k4studios.com/test-page-${index}/`)];
 try {
  fs.copyFileSync('scripts/purge-public-page-cache.ps1', files.script);
  fs.writeFileSync(files.urls, urls.join('\n'));
  fs.writeFileSync(files.credential, 'fixture');
  fs.writeFileSync(files.warmer, String.raw`
function Invoke-PublicCacheWarm([string[]]$Urls, [string]$PublishDirectory) {
    if ($script:purgeCalls -ne 2) { throw 'Warming began before the purge finished.' }
    if ($headers -or $cachePurgeToken) { throw 'Purge authentication was still in scope.' }
    foreach ($url in $Urls) { @{ url = $url; status = 'fetched' } }
}
`);
  for (const failSecondBatch of [false, true]) {
   const command = String.raw`
$script:purgeCalls = 0
function ConvertTo-SecureString([string]$Value) {
    Microsoft.PowerShell.Security\ConvertTo-SecureString 'fake token for test' -AsPlainText -Force
}
function Invoke-RestMethod($Uri, $Method, $Headers, $ContentType, $Body, $TimeoutSec) {
    $script:purgeCalls++
    if ($env:TEST_PURGE_FAIL_SECOND -eq 'yes' -and $script:purgeCalls -eq 2) { throw 'Test purge failed.' }
    @{ success = $true }
}
& ./scripts/purge-public-page-cache.ps1 -UrlListFile urls.txt
`;
   const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], {
    cwd: directory, encoding: 'utf8', windowsHide: true,
    env: { ...process.env, TEST_PURGE_FAIL_SECOND: failSecondBatch ? 'yes' : 'no' },
   });
   assert.equal(result.status, failSecondBatch ? 1 : 0, result.stderr);
   const report = JSON.parse(fs.readFileSync(files.report, 'utf8').replace(/^\uFEFF/, ''));
   assert.equal(report.status, failSecondBatch ? 'failed' : 'passed');
   assert.deepEqual(report.warm.map(row => row.url), failSecondBatch ? urls.slice(0, 30) : urls);
  }
 } finally {
  for (const file of Object.values(files)) fs.rmSync(file, { force: true });
  fs.rmdirSync(scripts);
  fs.rmdirSync(netlify);
  fs.rmdirSync(directory);
 }
});

test('homepage warming discovers the published local stylesheet links', () => {
 const command = String.raw`
. ./scripts/warm-purged-pages.ps1
$html = @'
<link rel="stylesheet" href="/_astro/index.DmhwPVrF.css">
<link href='/_astro/Wild-West.C1bplpu0.css' rel='stylesheet'>
<link rel="preload" as="style" href="/_astro/preload.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/style.css">
<link rel="stylesheet" href="/api/style.css">
'@
@(Get-HomepageStylesheetUrls $html) | ConvertTo-Json -Compress
`;
 const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], {
  encoding: 'utf8', windowsHide: true,
 });
 assert.equal(result.status, 0, result.stderr);
 assert.deepEqual(JSON.parse(result.stdout), [
  'https://www.k4studios.com/_astro/index.DmhwPVrF.css',
  'https://www.k4studios.com/_astro/Wild-West.C1bplpu0.css',
 ]);
});
