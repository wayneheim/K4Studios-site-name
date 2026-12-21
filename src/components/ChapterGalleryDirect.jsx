import ChapterGalleryBase from "./ChapterGalleryBase.jsx";
import { getDirectChapterConfig } from "@/data/chapterDirectConfigs.js";

const galleryLoaders = import.meta.glob([
  '../data/Galleries/**/*.mjs',
  '../data/Other/Archive/Archive.mjs',
  '../data/Other/K4-Select-Series/Engrained/Engrained-Series.mjs',
]);

export default function ChapterGalleryDirect({
  directImagePayload,
  initialImageId,
  galleryPath,
  merchantSketchVariant = false,
  initialMerchantProductKey = null,
  productGroup = directImagePayload?.productGroup || null,
}) {
  const directConfig = getDirectChapterConfig(galleryPath);

  if (!directConfig) {
    throw new Error(`Missing direct gallery config for ${galleryPath}`);
  }

  const loadFullGallery = async () => {
    const loader = galleryLoaders[directConfig.galleryModulePath];
    if (!loader) {
      throw new Error(`Missing gallery module loader for ${directConfig.galleryModulePath}`);
    }

    if (!productGroup) return (await loader()).galleryData || [];

    const [{ galleryData = [] }, routes] = await Promise.all([
      loader(),
      fetch('/merchant-canonical-paths.json').then(response => {
        if (!response.ok) throw new Error('Canonical artwork navigation data unavailable');
        return response.json();
      }),
    ]);
    return galleryData.map(image => ({
      ...image,
      canonicalArtworkPath: routes.canonicalById[image.id] || `${galleryPath}/${image.id}`,
    }));
  };

  return (
    <ChapterGalleryBase
      directImagePayload={directImagePayload}
      loadFullGallery={loadFullGallery}
      basePath={galleryPath}
      titleBase={directConfig.titleBase}
      sectionKey={directConfig.sectionKey}
      swipeHintKey={directConfig.swipeHintKey}
      initialImageId={initialImageId}
      merchantSketchVariant={merchantSketchVariant}
      initialMerchantProductKey={initialMerchantProductKey}
      productGroup={productGroup}
    />
  );
}
