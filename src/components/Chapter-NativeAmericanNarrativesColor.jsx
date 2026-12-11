import ChapterGalleryBase from './ChapterGalleryBase.jsx';
import { galleryData as rawData } from '@/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Native-Americans/NA-Narratives-Color.mjs';

export default function NativeAmericanNarrativesColor(props) {
  return <ChapterGalleryBase rawData={rawData}
    basePath="/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Native-Americans/NA-Narratives-Color"
    titleBase="Native American Narratives - Color"
    sectionKey="/Facing-History/Wild-West/Native-Americans-Narratives-Color"
    swipeHintKey="Native-Americans-Narratives-Color" {...props} />;
}
