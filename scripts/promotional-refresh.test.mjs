import test from 'node:test';
import assert from 'node:assert/strict';
import {isPromotionalImage} from '../src/utils/promotionalImages.mjs';
import {choosePromotionalReplacement,refreshPromotionalSource} from './lib/promotional-refresh.mjs';
const row=(id,visibility='show',galleryPath='/Galleries/Test')=>({galleryPath,image:{id,visibility,title:id+' title',alt:id+' alt',rating:4}});
test('promotional pools exclude hidden/archived/disabled records and retain visible normal records',()=>{
 for(const visibility of ['hidden','hide','ghost','non','none',''])assert.equal(isPromotionalImage(row('i-old',visibility).image),false);
 assert.equal(isPromotionalImage(row('i-archived').image,'/Other/Archive'),false);
 assert.equal(isPromotionalImage({...row('i-old').image,hidden:true}),false);
 assert.equal(isPromotionalImage({...row('i-old').image,show:false}),false);
 assert.equal(isPromotionalImage(row('i-good','normal').image),true);
});
test('replacement is deterministic, collection-specific and excludes already-used samples',()=>{
 const original=row('i-old','hidden'),a=row('i-a'),b=row('i-b'),other=row('i-other','show','/Galleries/Other');
 const pool=[original,a,b,other];
 const selected=choosePromotionalReplacement(pool,original,new Set(['i-a']));
 assert.equal(selected.image.id,'i-b');assert.deepEqual(selected,choosePromotionalReplacement(pool.toReversed(),original,new Set(['i-a'])));
 assert.throws(()=>choosePromotionalReplacement([original,other],original),/No visible promotional replacement/);
});
test('refresh changes image identity, chapter link and image metadata together without changing surrounding prose',()=>{
 const original=row('i-old','hidden'),replacement=row('i-new');
 const source=`const sample={id:'i-old',src:'/img/i-old/old-title.jpg',href:'/Galleries/Test/i-old',alt:'Old caption',title:'Old name'};\n<p>Preserve authored prose.</p><img src={getProxySrc('i-old')} alt="Old caption">`;
 const result=refreshPromotionalSource(source,original,replacement);
 assert.ok(!result.includes('i-old'));assert.ok(result.includes('/Galleries/Test/i-new'));assert.ok(result.includes('/img/i-new/l.jpg'));
 assert.ok(result.includes("alt:'i-new alt'"));assert.ok(result.includes('alt="i-new alt"'));assert.ok(result.includes('<p>Preserve authored prose.</p>'));
 const json=JSON.parse(refreshPromotionalSource('{"hero":{"id":"i-old","src":"/img/i-old/l.jpg","alt":"Old description","title":"Old title"}}',original,replacement));
 assert.equal(json.hero.alt,'i-new alt');assert.equal(json.hero.title,'i-new title');
});
