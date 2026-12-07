import {createHash} from 'node:crypto';

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
}

// Read-only release evidence from the actual rendered chapter data. This does
// not freeze catalog updates: deployment compares the reported digest only.
export function fingerprintMerchantChapters(compiled) {
  const hash = createHash('sha256');
  for (const id of [...compiled.keys()].sort()) {
    const {page, schema} = compiled.get(id);
    hash.update(JSON.stringify(stable({groupId: id, canonical: page.canonical,
      schema, selection: page.selection})) + '\n');
  }
  return hash.digest('hex');
}
