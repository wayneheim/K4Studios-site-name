import assert from 'node:assert/strict';
// The migration freezes historical fields. Routine builds must instead accept
// only price/availability/group values verified against current source data.
export function assertMerchantFeedIntegrity(items,original,byOfferId,{migration=false,approvedAdditions=[]}={}) {
 const previous=new Map(original.map(item=>[item['g:id'],item]));
 const additions=migration?[]:approvedAdditions;
 for(const item of additions) {
  assert.ok(item['g:id']&&!previous.has(item['g:id']),'Approved additions cannot duplicate or replace historical feed IDs');
  previous.set(item['g:id'],item);
 }
 const baseline=[...original,...additions];
 const expected=migration?original:baseline.filter(item=>byOfferId.has(item['g:id']));
 assert.equal(items.length,expected.length,'No unexplained feed offer additions or deletions');
 assert.equal(new Set(items.map(item=>item['g:id'])).size,items.length,'Duplicate feed ID');
 let commercialChanges=0;
 for(const item of items) {
  const before=previous.get(item['g:id']),row=byOfferId.get(item['g:id']);assert.ok(before&&row,'Unknown/ineligible feed ID');
  const comparable={...item,'g:link':before['g:link']};
  if(!migration)for(const field of ['g:price','g:availability','g:item_group_id'])comparable[field]=before[field];
  assert.deepEqual(comparable,before,migration?'Only landing link may change during migration':'Unexpected immutable feed field change');
  assert.equal(item['g:link'],row.offer.url);assert.equal(item['g:price'],row.offer.price.toFixed(2)+' '+row.offer.currency);
  assert.equal(item['g:availability'],row.offer.availability);assert.equal(item['g:item_group_id'],row.offer.groupId);
  if(['g:price','g:availability','g:item_group_id'].some(field=>item[field]!==before[field]))commercialChanges++;
 }
 return {policy:migration?'strict-migration':'current-authoritative-catalog',commercialChanges,approvedAdditions:additions.filter(item=>byOfferId.has(item['g:id'])).length,
  retiredRemoved:original.filter(item=>!byOfferId.has(item['g:id'])).length,
  feedIdsAndAllOtherFieldsPreserved:items.length===original.length&&commercialChanges===0};
}
