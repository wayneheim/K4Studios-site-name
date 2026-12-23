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

    return (await loader()).galleryData || [];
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
