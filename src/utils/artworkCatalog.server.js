import routes from '../data/artworkRoutes.generated.json';
import {isPromotionalImage} from './promotionalImages.mjs';
const modules=import.meta.glob([
 '../data/Galleries/**/*.mjs',
 '../data/Other/Archive/Archive.mjs',
 '../data/Other/K4-Select-Series/Engrained/*.mjs',
],{eager:true});
const byRoute=new Map();
for(const [file,module]of Object.entries(modules)){
 const gallery=file.replace(/^\.\.\/data/,'').replace(/\.mjs$/,'').replace(/^\/Other\/Archive\/Archive$/,'/Other/Archive');
 for(const image of module.galleryData||[])if(isPromotionalImage(image,gallery))byRoute.set(gallery+'/'+image.id,image);
}
export function requireArtworkById(id){
 const route=routes.byId[id]?.canonical;
 const image=route&&byRoute.get(route);
 if(!image)throw Error('Artwork missing from the current route manifest: '+id);
 return image;
}
