import test from 'node:test';
import assert from 'node:assert/strict';
import {buildArtworkRoutes,artworkRedirectRules} from './lib/artwork-routes.mjs';
import {legacyMerchantTarget} from '../src/lib/commerce/merchantRedirects.mjs';
const image=(id,visibility='show')=>({id,visibility});
test('successive gallery moves retain all old paths and redirect straight to the newest chapter',()=>{
 const first=buildArtworkRoutes({'/Galleries/A':[image('i-one')]});
 const second=buildArtworkRoutes({'/Galleries/B':[image('i-one')]},first.history);
 const third=buildArtworkRoutes({'/Galleries/C':[image('i-one')]},second.history);
 assert.deepEqual(third.moved.map(row=>[row.from,row.to]),[['/Galleries/A/i-one','/Galleries/C/i-one'],['/Galleries/B/i-one','/Galleries/C/i-one']]);
 assert.ok(artworkRedirectRules(third).every(rule=>rule.includes('https://www.k4studios.com/Galleries/C/i-one')));
});
test('hidden copies do not outrank a visible Archive, and fully removed artworks get explicit 410 rules',()=>{
 const history=buildArtworkRoutes({'/Galleries/A':[image('i-one'),image('i-two')]});
 const next=buildArtworkRoutes({'/Galleries/B':[image('i-one','hidden'),image('i-two','hidden')],'/Other/Archive':[image('i-one')]},history.history);
 assert.equal(next.byId['i-one'].canonical,'/Other/Archive/i-one');assert.equal(next.moved[0].archived,true);
 assert.equal(next.gone[0].id,'i-two');assert.equal(artworkRedirectRules(next).filter(rule=>rule.endsWith('410!')).length,3);
 const routing={canonicalById:{},retiredById:{'i-one':'/Other/Archive/i-one','i-two':null}};
 const target=new URL(legacyMerchantTarget('/Galleries/A/i-one/print/sketch-5x7-pearl?gclid=keep',routing));
 assert.equal(target.pathname,'/Other/Archive/i-one');assert.equal(target.searchParams.get('gclid'),'keep');
 assert.equal(legacyMerchantTarget('/Galleries/A/i-two-sketch',routing),null);
});
test('still-valid gallery copies do not acquire redirects, and Merchant family canonicals win',()=>{
 const initial=buildArtworkRoutes({'/Galleries/A':[image('i-one')]});
 const copies=buildArtworkRoutes({'/Galleries/A':[image('i-one')],'/Galleries/B':[image('i-one')]},initial.history);
 assert.equal(copies.moved.length,0);assert.equal(copies.byId['i-one'].canonical,'/Galleries/A/i-one');
 const moved=buildArtworkRoutes({'/Galleries/B':[image('i-one')]},initial.history);
 assert.match(artworkRedirectRules(moved,{canonicalById:{'i-one':'/Galleries/Family/i-parent'}})[0],/\/Galleries\/Family\/i-parent\?print=:variant 301!$/);
});
