import fs from 'node:fs';import path from 'node:path';
export function nativeImageBuildPolicy(root){
 let policy;try{policy=JSON.parse(fs.readFileSync(path.join(root,'scripts/config/native-image-delivery.json'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;policy={enabled:false};}
 return {...policy,enabled:policy.enabled===true||process.env.K4_NATIVE_IMAGES_ENABLED==='true'};
}
