// Isolated one-artwork pilot. Keep source and destination identities distinct.
export function pilotAliases(verified) {
  if (verified.imageKey !== 'i-gJ9dPt9' || verified.results.length !== 3 ||
      new Set(verified.results.map(asset => asset.slot)).size !== 3)
    throw Error('Unexpected pilot artwork/derivatives');
  return verified.results.flatMap(asset => {
    const {key: sourceKey, ...display} = asset;
    if (!['s','m','l'].includes(asset.slot) || !sourceKey?.startsWith('webp/i-gJ9dPt9/') ||
        !/^[a-f0-9]{64}$/.test(asset.sha256) || asset.mime !== 'image/webp')
      throw Error('Unapproved source derivative');
    const tails = [asset.slot+'.webp', asset.slot === 'l' ? 'the-pack-horse-western-cowboy-art.webp' : asset.slot+'/the-pack-horse-western-cowboy-art.webp'];
    return tails.map(tail => {
      const destinationKey = 'img/i-gJ9dPt9/'+tail;
      return {...display, sourceKey, destinationKey, publicPath:'/'+destinationKey};
    });
  });
}
