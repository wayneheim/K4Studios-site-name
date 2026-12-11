// Read-only local preparation from Scout's live export; never uses credentials.
import fs from 'node:fs/promises';import crypto from 'node:crypto';
const input=process.argv[2];if(!input)throw Error('Provide the exact live custom-WAF entrypoint export');
const raw=await fs.readFile(input,'utf8'),data=JSON.parse(raw),before=data.result||data;
const packet=JSON.parse(await fs.readFile('tmp/native-release-20261210/scout-package-private.json','utf8'));
if(before.id!==packet.waf.rulesetId||before.rules?.length!==5)throw Error('Expected original five-rule WAF entrypoint');
const candidates=before.rules.filter(r=>r.description===packet.waf.targetDescription);
if(candidates.length!==1||candidates[0].action!=='block'||candidates[0].enabled===false)throw Error('Original target Block rule is not unique');
const target=candidates[0],term=/starts_with\s*\(\s*lower\s*\(\s*http\.request\.uri\.path\s*\)\s*,\s*"\/img\/"\s*\)/g;
const matches=[...target.expression.matchAll(term)];if(matches.length!==1)throw Error('Require exactly one original /img/ branch; no guessed rewrite');
const expanded=target.expression.replace(term,value=>'('+value+' or starts_with(lower(http.request.uri.path), "/img-worker/"))');
const expression='('+expanded+') or '+packet.waf.originRestriction+' or '+packet.waf.managedEmergencyBranch;
if(expression.length>4096)throw Error('Native WAF expression exceeds the Free rule size');
const policy={...packet.waf.managedPolicyRecord,ruleId:target.id};
await fs.writeFile('tmp/native-release-20261210/waf-amendment-private.json',JSON.stringify({rulesetId:before.id,ruleId:target.id,liveVersion:before.version,sourceSha256:crypto.createHash('sha256').update(raw).digest('hex'),patch:{expression},originalRuleset:before,managedPolicyRecord:policy,expressionSha256:crypto.createHash('sha256').update(expression).digest('hex')},null,2)+'\n');
console.log(JSON.stringify({ruleId:target.id,characters:expression.length,originalRuleCount:5,otherRulesChanged:0,productionWrites:0}));
