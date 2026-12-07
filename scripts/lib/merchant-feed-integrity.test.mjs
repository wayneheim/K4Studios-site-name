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
