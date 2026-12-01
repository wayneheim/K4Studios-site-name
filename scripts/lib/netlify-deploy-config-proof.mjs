// Inspect only the resolved routing settings; never output environment values.
import fs from 'node:fs';import assert from 'node:assert/strict';
import BaseCommand from '../../node_modules/netlify-cli/dist/commands/base-command.js';
const original=BaseCommand.prototype.getConfig;
BaseCommand.prototype.getConfig=async function(...args){const r=await original.apply(this,args);const proxy=(r.config.redirects||[]).find(rule=>rule.from==='/__k4exp/*');
 const proof={checkedAt:new Date().toISOString(),configPath:r.configPath,expeditionProxy:proxy?{from:proxy.from,to:proxy.to,status:proxy.status,force:proxy.force}:null,redirectCount:r.config.redirects?.length||0};
 if(process.env.K4_DEPLOY_PROOF_FILE)fs.writeFileSync(process.env.K4_DEPLOY_PROOF_FILE,JSON.stringify(proof,null,2));
 if(process.env.K4_EXPECT_EXPEDITION_PROXY==='1')assert.equal(proxy?.to,'https://expeditions-live.k4studios.com/:splat','Resolved deployment must include the Expedition proxy');return r;};
