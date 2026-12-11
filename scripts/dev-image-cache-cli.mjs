import { createDevImageCache } from './lib/dev-image-cache.mjs';
const [command = 'status', ...args] = process.argv.slice(2);
const option = flag => { const index = args.indexOf(flag); return index < 0 ? undefined : args[index + 1]; };
try {
  const cache = await createDevImageCache();
  if (command === 'status') console.log(JSON.stringify(await cache.status(), null, 2));
  else if (command === 'refresh') console.log(JSON.stringify(await cache.refresh({ imageId: option('--image'), gallery: option('--gallery'), all: args.includes('--all') }), null, 2));
  else if (command === 'clear') console.log(JSON.stringify(await cache.clear(), null, 2));
  else throw Error('Use status, refresh --image <ImageKey>, refresh --gallery <path>, refresh --all, or clear');
} catch (error) { console.error(error.message); process.exitCode = 1; }
