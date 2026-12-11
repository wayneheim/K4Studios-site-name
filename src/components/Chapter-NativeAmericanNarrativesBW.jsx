import ChapterGalleryBase from './ChapterGalleryBase.jsx';
import { galleryData as rawData } from '@/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Native-Americans/NA-Narratives-Black-White.mjs';

export default function NativeAmericanNarrativesBW(props) {
  return <ChapterGalleryBase rawData={rawData}
    basePath="/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Native-Americans/NA-Narratives-Black-White"
    titleBase="Native American Narratives - Black and White"
    sectionKey="/Facing-History/Wild-West/Native-Americans-Narratives-BW"
    swipeHintKey="Native-Americans-Narratives-BW" {...props} />;
}
