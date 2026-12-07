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

  const loadFullGallery = () => {
    const loader = galleryLoaders[directConfig.galleryModulePath];
    if (!loader) {
      throw new Error(`Missing gallery module loader for ${directConfig.galleryModulePath}`);
    }

    return loader().then(async (mod) => {
      const images=mod.galleryData || [];
      if(!productGroup)return images;
      const response=await fetch('/merchant-canonical-paths.json');
      if(!response.ok)throw Error('Canonical artwork navigation data unavailable');
      const routes=await response.json();
      return images.map(image=>({...image,canonicalArtworkPath:routes.canonicalById[image.id] || `${galleryPath}/${image.id}`}));
    });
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
