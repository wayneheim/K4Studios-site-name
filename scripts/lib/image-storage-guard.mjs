// Keep a margin below the account's 10 GB Standard storage allowance. This
// checks storage, not a promise about traffic/operation charges on the account.
export function imageStorageGuard(metrics, limit = 8_000_000_000) {
  const standard = metrics?.standard;
  if (!standard || !['uploaded','published'].every(key => Number.isFinite(standard[key]?.payloadSize) && Number.isFinite(standard[key]?.metadataSize)))
    throw new Error('Free storage could not be verified');
  let reserved = ['uploaded','published'].reduce((sum,key) => sum + standard[key].payloadSize + standard[key].metadataSize, 0);
  return {
    get reservedBytes() { return reserved; },
    limitBytes: limit,
    reserve(bytes) {
      if (!Number.isInteger(bytes) || bytes < 0 || reserved + bytes > limit) throw new Error('Free storage guard reached');
      reserved += bytes;
    },
  };
}
