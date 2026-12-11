import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';

test('page purge accepts only bounded public collection queries and keeps protected paths and arbitrary queries blocked',()=>{
 const workspace=process.cwd(),temporary=path.resolve('tmp');fs.mkdirSync(temporary,{recursive:true});const directory=fs.mkdtempSync(path.join(temporary,'page-purge-validation-'));
 const validate=urls=>{const file=path.join(directory,'urls.txt');fs.writeFileSync(file,urls.join('\n'));return spawnSync('powershell.exe',['-NoProfile','-File','scripts/purge-public-page-cache.ps1','-UrlListFile',path.relative(workspace,file),'-ValidateOnly'],{encoding:'utf8',windowsHide:true});};
 try{
  const good=validate(['https://www.k4studios.com/Galleries/Test/all?theme=humor&view=grid','https://www.k4studios.com/Galleries/Test/all?view=grid','https://www.k4studios.com/Galleries/Test/all/themes/__empty/']);assert.equal(good.status,0,good.stderr);assert.match(good.stdout,/no credential read or purge performed/);
  for(const url of ['https://external.example/Galleries/Test/all?theme=humor','https://www.k4studios.com/.netlify/functions/x','https://www.k4studios.com/api/test/all?theme=humor','https://www.k4studios.com/Galleries/Test/all?unknown=value','https://www.k4studios.com/Galleries/Test/all?theme=humor&theme=horses','https://www.k4studios.com/Galleries/Test/all?theme=..%2Fadmin','https://www.k4studios.com/Galleries/Test?theme=humor'])assert.notEqual(validate([url]).status,0,url);
 }finally{assert.ok(directory.startsWith(temporary+path.sep));fs.rmSync(directory,{recursive:true,force:true});}
});
