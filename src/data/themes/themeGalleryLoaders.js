// These public gallery modules load only when a theme explicitly includes them.
const loaders = {
  'src/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color.mjs':
    () => import('../Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color.mjs'),
  'src/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Black-White.mjs':
    () => import('../Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Black-White.mjs'),
};

export function loadAdditionalThemeGalleries(theme) {
  return Promise.all((theme.additionalDatasets || []).map(async dataset => {
    if (!loaders[dataset]) throw new Error(`No public theme gallery loader for ${dataset}`);
    const { galleryData } = await loaders[dataset]();
    if (!Array.isArray(galleryData)) throw new Error(`Missing theme gallery data for ${dataset}`);
    return { dataset, galleryData };
  }));
}
