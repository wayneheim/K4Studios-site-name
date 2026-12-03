const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

const IMAGE_URL_FIELDS = Object.freeze({
  src: ['ImageSizeXLarge', 'sizexlarge'],
  srcXL: ['ImageSizeXLarge', 'sizexlarge'],
  srcL: ['ImageSizeLarge', 'sizelarge'],
  srcM: ['ImageSizeMedium', 'sizemedium'],
  srcS: ['ImageSizeSmall', 'sizesmall'],
  srcX2: ['ImageSizeX2Large', 'sizex2large'],
  srcOriginal: ['ImageSizeOriginal', null],
});
const relatedUri = value => typeof value === 'string' ? value : value?.Uri;

async function createLocalOwnerApi() {
  if (process.env.NETLIFY_DEV !== 'true') {
    throw new Error('Image URL fetching is available in the local admin tools only.');
  }
  const root = process.cwd();
  const local = {};
  for (const file of ['.env', '.env.local']) {
    const filename = path.join(root, file);
    if (fs.existsSync(filename)) Object.assign(local, dotenv.parse(fs.readFileSync(filename)));
  }
  const env = { ...local, ...process.env };
  const filename = path.join(root, 'tmp', 'smugmug-owner-auth.json');
  if (!fs.existsSync(filename)) throw new Error('The saved SmugMug owner connection was not found.');
  const owner = JSON.parse(fs.readFileSync(filename, 'utf8'));
  for (const name of ['SMUGMUG_ACCESS_TOKEN', 'SMUGMUG_ACCESS_TOKEN_SECRET']) env[name] = owner[name];
  if (['SMUGMUG_API_KEY', 'SMUGMUG_API_SECRET', 'SMUGMUG_ACCESS_TOKEN', 'SMUGMUG_ACCESS_TOKEN_SECRET'].some(name => !env[name])) {
    throw new Error('The saved SmugMug owner connection is incomplete.');
  }
  const { createOwnerApi } = await import('../../cloudflare-worker/src/images/cloud/smugmug.js');
  const api = createOwnerApi(env);
  const auth = await api('/api/v2!authuser');
  if (!owner.userUri || auth.Response?.User?.Uri !== owner.userUri) {
    throw new Error('The saved SmugMug owner identity could not be verified.');
  }
  api.ownerNickname = auth.Response.User.NickName;
  return api;
}

function validatedImageUrl(value, imageId) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.smugmug.com') || !url.pathname.includes(`/${imageId}/`)) return null;
    return value;
  } catch { return null; }
}

async function fetchImageUrls(imageId, fields, suppliedApi, seed) {
  if (!/^i-[A-Za-z0-9]+$/.test(imageId || '') || imageId === 'i-k4studios') throw new Error('Invalid image ID.');
  if (!Array.isArray(fields) || !fields.length || fields.some(field => !Object.hasOwn(IMAGE_URL_FIELDS, field))) {
    throw new Error('Invalid image URL fields.');
  }
  const api = suppliedApi || await createLocalOwnerApi();
  const imageKey = imageId.slice(2);
  // Album expansions already contain the size metadata. Size-specific owner
  // requests must use the global image endpoint, rather than the album URI.
  const seeded = Boolean(seed?.image?.ImageKey === imageKey && Number.isInteger(seed.image.Serial)
    && seed.image.Serial >= 0 && seed.details);
  const result = seeded ? {Response:{Image:{...seed.image, Uri:`/api/v2/image/${imageKey}-${seed.image.Serial}`}}}
    : await api(`/api/v2/image/${imageKey}`, { _verbosity: 3, _expand: 'ImageSizeDetails' });
  const image = result.Response?.Image;
  if (image?.ImageKey !== imageKey || !/^\/api\/v2\/image\/[A-Za-z0-9-]+$/.test(image.Uri || '')) {
    throw new Error('SmugMug did not return the requested image.');
  }
  const detailsUri = relatedUri(image.Uris?.ImageSizeDetails);
  const details = (seeded && seed.details) || result.Expansions?.[detailsUri]?.ImageSizeDetails
    || (detailsUri ? (await api(detailsUri)).Response?.ImageSizeDetails : {}) || {};
  const sizes = new Map();
  const values = {};
  const unavailable = [];
  const requested = [...new Set(fields)];
  const unique = new Map(requested.map(field => IMAGE_URL_FIELDS[field]));
  const fetched = await Promise.allSettled([...unique].map(async ([name, endpoint]) => {
    let size = details[name];
    if (!size?.Url && endpoint) {
      try { size = (await api(`${image.Uri}!${endpoint}`)).Response?.[name]; }
      catch (error) {
        if (!/^SmugMug HTTP (?:403|404)$/.test(error.message)) throw error;
      }
    }
    return [name, validatedImageUrl(size?.Url, imageId)];
  }));
  for (const result of fetched) {
    if (result.status === 'rejected') throw result.reason;
    sizes.set(...result.value);
  }
  for (const field of requested) {
    const [name] = IMAGE_URL_FIELDS[field];
    const url = sizes.get(name);
    if (url) values[field] = url;
    else unavailable.push(field);
  }
  return { imageId, values, unavailable };
}

module.exports = { IMAGE_URL_FIELDS, fetchImageUrls, validatedImageUrl, createLocalOwnerApi };
