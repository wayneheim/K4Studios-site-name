// Keep persisted fields that an older admin client does not know about.
// New records still go through each writer's normalizer. An omitted/undefined
// field means unchanged; intentional clearing uses the single-record patch API.
function mergeStoredRecord(stored, incoming) {
  const merged = { ...(stored || {}) };
  for (const [field, value] of Object.entries(incoming || {})) {
    if (value !== undefined) merged[field] = value;
  }
  return merged;
}

function serializeWithStoredFields(records, normalize, storedRecords = []) {
  const byId = new Map(storedRecords.filter(Boolean).map(record => [record.id, record]));
  return records.map(record => mergeStoredRecord(byId.get(record?.id), normalize(record)));
}

module.exports = { mergeStoredRecord, serializeWithStoredFields };
