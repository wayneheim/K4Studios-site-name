import test from 'node:test';import assert from 'node:assert/strict';import {assertMerchantFeedIntegrity} from './merchant-feed-integrity.mjs';
test('routine feed guards allow only authoritative commercial updates; migration stays strict',()=>{
 const before={'g:id':'id','g:title':'Art','g:link':'https://example.test/old','g:price':'25.00 USD','g:availability':'in_stock','g:item_group_id':'art'};
 const offer={url:'https://example.test/art?print=key',price:30,currency:'USD',availability:'out_of_stock',groupId:'art'};
 const catalog=new Map([['id',{offer}]]),after={...before,'g:link':offer.url,'g:price':'30.00 USD','g:availability':'out_of_stock'};
 assert.equal(assertMerchantFeedIntegrity([after],[before],catalog).commercialChanges,1);
 assert.throws(()=>assertMerchantFeedIntegrity([after],[before],catalog,{migration:true}));
 assert.throws(()=>assertMerchantFeedIntegrity([{...after,'g:price':'31.00 USD'}],[before],catalog));
 assert.throws(()=>assertMerchantFeedIntegrity([{...after,'g:title':'Unexpected'}],[before],catalog));
 assert.throws(()=>assertMerchantFeedIntegrity([],[before],catalog));
 assert.equal(assertMerchantFeedIntegrity([],[before],new Map()).retiredRemoved,1);
});

test('only exact approved additions expand the feed; historical IDs and strict migration stay protected',()=>{
 const before={'g:id':'old','g:title':'Original artwork','g:link':'https://example.test/old','g:price':'25.00 USD','g:availability':'in_stock','g:item_group_id':'old-art'};
 const addition={'g:id':'approved','g:title':'Approved artwork','g:link':'https://example.test/new','g:price':'75.00 USD','g:availability':'in_stock','g:item_group_id':'new-art'};
 const catalog=new Map([
  ['old',{offer:{url:before['g:link'],price:25,currency:'USD',availability:'in_stock',groupId:'old-art'}}],
  ['approved',{offer:{url:addition['g:link'],price:75,currency:'USD',availability:'in_stock',groupId:'new-art'}}],
 ]);
 const options={approvedAdditions:[addition]};
 assert.equal(assertMerchantFeedIntegrity([before,addition],[before],catalog,options).approvedAdditions,1);
 assert.throws(()=>assertMerchantFeedIntegrity([before,addition],[before],catalog));
 assert.throws(()=>assertMerchantFeedIntegrity([before],[before],catalog,options));
 assert.throws(()=>assertMerchantFeedIntegrity([before,{...addition,'g:title':'Unapproved change'}],[before],catalog,options));
 assert.throws(()=>assertMerchantFeedIntegrity([before,addition],[before],catalog,{...options,migration:true}));
 assert.throws(()=>assertMerchantFeedIntegrity([before],[before],catalog,{approvedAdditions:[before]}));
 assert.throws(()=>assertMerchantFeedIntegrity([before,addition],[before],catalog,{approvedAdditions:[addition,addition]}));
});
