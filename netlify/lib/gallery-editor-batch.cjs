const path = require('node:path');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const post = body => ({ httpMethod: 'POST', body: JSON.stringify(body) });
const reply = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function saveGalleryEditorBatch({ datasetPath, edits }, dependencies) {
  const { fs, resolveDatasetAbsolute, createGalleryItemHandler, createRegistryHandler, root=process.cwd() } = dependencies;
  if (!Array.isArray(edits) || !edits.length || edits.some(edit => !edit || typeof edit.id !== 'string' || !edit.patch || Array.isArray(edit.patch) || typeof edit.patch !== 'object')) {
    return reply(400, { error: 'A batch needs image IDs and field patches.' });
  }
  if (new Set(edits.map(edit => edit.id.toLowerCase())).size !== edits.length) return reply(400, { error: 'Duplicate image IDs in batch.' });
  let galleryPath;
  try { galleryPath = resolveDatasetAbsolute(datasetPath); }
  catch (error) { return reply(400, { error: error.message }); }
  const registryPath = path.join(root, 'src/data/seriesRegistry.json');
  const read = async filename => {
    try { return await fs.readFile(filename, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  };
  const original = new Map([[galleryPath, await read(galleryPath)], [registryPath, await read(registryPath)]]);
  if (original.get(galleryPath) === undefined) return reply(404, { error: 'Gallery dataset not found.' });
  const staged = new Map(original);
  const memory = {
    async readFile(filename) {
      if (!staged.has(filename)) throw new Error('Unexpected batch file.');
      const value = staged.get(filename);
      if (value === undefined) { const error = new Error('File not found'); error.code = 'ENOENT'; throw error; }
      return value;
    },
    async writeFile(filename, text) {
      if (!staged.has(filename)) throw new Error('Unexpected batch file.');
      staged.set(filename, text);
    },
  };
  const gallery = createGalleryItemHandler(memory, { stageOnly: true });
  const registry = createRegistryHandler(memory);
  const normalizedDataset = '/' + String(datasetPath).replace(/^\/+/, '').replace(/\\/g, '/');
  const allowed = new Set(['register', 'setEditionData', 'setArtistProof']);
  const requests = [];

  // Stage every record before writing either physical file. The caller/browser
  // can disappear after this request starts; no later browser requests are needed.
  for (const edit of edits) {
    const response = await gallery(post({ datasetPath, id: edit.id, patch: edit.patch }));
    if (response.statusCode !== 200) return reply(response.statusCode, { error: `Batch validation failed for ${edit.id}: ${response.body}` });
    if (edit.patch.status === 'removed') {
      requests.push({ action: 'removeOccurrence', imageId: edit.id, galleryPath: normalizedDataset });
      continue;
    }
    if (edit.registryRequests !== undefined && !Array.isArray(edit.registryRequests)) return reply(400, { error: 'Invalid registry requests.' });
    for (const request of edit.registryRequests || []) {
      if (!allowed.has(request.action) || request.imageId !== edit.id || (request.galleryPath !== undefined && request.galleryPath !== normalizedDataset)) {
        return reply(400, { error: 'Registry request does not match its image and dataset.' });
      }
      requests.push(request);
    }
  }
  for (const request of requests) {
    const response = await registry(post(request));
    if (response.statusCode !== 200) return reply(response.statusCode, { error: `Pricing validation failed for ${request.imageId}: ${response.body}` });
  }

  const stagedGallery = JSON.parse((await gallery({ httpMethod: 'GET', queryStringParameters: { datasetPath } })).body).items;
  const stagedRegistry = staged.get(registryPath) ? JSON.parse(staged.get(registryPath)) : { images: {}, series: {} };
  const findSeries = imageId => {
    const id = stagedRegistry.images[`${imageId}:${normalizedDataset}`] || Object.entries(stagedRegistry.images).find(([key]) => key.startsWith(imageId + ':'))?.[1];
    return stagedRegistry.series[id];
  };
  for (const edit of edits) {
    const saved = stagedGallery.find(item => item.id.toLowerCase() === edit.id.toLowerCase());
    if (edit.patch.status === 'removed') {
      if (saved) return reply(409, { error: `Removal verification failed for ${edit.id}.` });
      continue;
    }
    for (const [field, expected] of Object.entries(edit.patch)) {
      let actual = saved?.[field];
      if (field === 'notes' || field === 'collectorNotes') actual = saved?.notes ?? saved?.collectorNotes ?? '';
      if (field === 'keywords') actual = saved?.keywords ?? saved?.tags ?? [];
      if (field === 'noSketch') actual = saved?.noSketch === true ? true : null;
      if (field === 'status') actual = saved?.status || null;
      if (expected === null && actual === undefined) actual = null;
      if (!same(actual, expected)) return reply(409, { error: `Field verification failed for ${edit.id}: ${field}.` });
    }
  }
  for (const request of requests) {
    const series = findSeries(request.imageId);
    const matches = (actual, expected) => same(actual, expected);
    let verified = true;
    if (request.action === 'register') {
      verified = matches(series?.tiers, request.tiers);
      for (const field of ['yearCreated', 'excludeSizes']) if (Object.hasOwn(request, field)) verified &&= matches(series?.[field], request[field]);
    } else if (request.action === 'setEditionData') {
      for (const field of ['soldBySize', 'printedBySize']) for (const [size, value] of Object.entries(request.data[field] || {})) {
        verified &&= matches(series?.editionData?.[request.data.tier]?.[field]?.[size], value);
      }
    } else if (request.action === 'setArtistProof') {
      const saved = series?.editionData?.[request.data.tier]?.artistProofsBySize?.[request.data.size];
      for (const [field, value] of Object.entries(request.data.proof)) verified &&= matches(saved?.[field], value);
    }
    if (!verified) return reply(409, { error: `Pricing verification failed for ${request.imageId}.` });
  }

  // Refuse to overwrite a concurrent edit made while the batch was prepared.
  for (const [filename, before] of original) if (await read(filename) !== before) return reply(409, { error: 'Source data changed while saving. Your queue is retained; retry.' });
  // Both complete outputs are ready before the first watched file changes.
  const deletedIds = edits.filter(edit => edit.patch.status === 'removed').map(edit => edit.id);
  if (deletedIds.length) {
    const { commitGalleryDeletion } = require('./gallery-graduation.cjs');
    try {
      await commitGalleryDeletion({ root, destination: galleryPath,
        before: original.get(galleryPath), contents: staged.get(galleryPath), deletedIds, io: fs,
        additionalFiles: staged.get(registryPath) !== original.get(registryPath)
          ? [{ filename: registryPath, before: original.get(registryPath), contents: staged.get(registryPath) }] : [],
      });
    } catch (error) { return reply(error.status || 500, { error: error.message }); }
  } else {
    for (const filename of [registryPath, galleryPath]) {
      if (staged.get(filename) !== original.get(filename)) await fs.writeFile(filename, staged.get(filename), 'utf8');
    }
  }
  for (const [filename, expected] of staged) if (await read(filename) !== expected) return reply(500, { error: 'Batch read-back failed. Keep the queue and retry.' });
  return reply(200, { ok: true, verified: true, savedIds: edits.map(edit => edit.id) });
}
module.exports = { saveGalleryEditorBatch };
