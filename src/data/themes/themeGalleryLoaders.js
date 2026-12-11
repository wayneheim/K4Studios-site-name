import { getThemeSourceDatasets } from '../../utils/themeModel.mjs';
// Static gallery chunks are imported on selection; no public function/API calls.
const modules = import.meta.glob('../Galleries/**/*.mjs');
const otherModules = import.meta.glob(['../Other/**/*.mjs', '!../Other/Photo-Shoots/**']);
const loaders = Object.fromEntries(Object.entries({...modules, ...otherModules})
  .map(([path, loader]) => ['src/data/' + path.replace(/^\.\.\//, ''), loader]));

export function loadAdditionalThemeGalleries(theme) {
  return Promise.all(getThemeSourceDatasets(theme).slice(1).map(async dataset => {
    if (!loaders[dataset]) throw new Error(`No public theme gallery loader for ${dataset}`);
    const { galleryData } = await loaders[dataset]();
    if (!Array.isArray(galleryData)) throw new Error(`Missing theme gallery data for ${dataset}`);
    return { dataset, galleryData };
  }));
}
