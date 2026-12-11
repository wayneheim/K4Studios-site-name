// Repository/build state only. Never copied to public/ or read by visitors.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const INVENTORY = 'src/data/image-asset-inventory.json';
const PENDING = 'src/data/image-import-pending.json';
const imageId = value => /^i-[A-Za-z0-9]+$/.test(value) && !/^i-k4(?:studios|video)/i.test(value);
const isPreparedGallery = filename => {
  const relative = filename.replaceAll('\\', '/').replace(/^\//, '');
  return relative.startsWith('src/data/Galleries/') || relative === 'src/data/Other/K4-Select-Series/Engrained/Engrained-Series.mjs';
};
function validatePending(value) {
  if (value?.version !== 1 || !Array.isArray(value.entries)) throw Error('Invalid pending image-import log');
  const events = new Set();
  for (const entry of value.entries) {
    if (!/^[a-f0-9-]{36}$/i.test(entry.eventId) || events.has(entry.eventId) || !imageId(entry.imageId)
      || !isPreparedGallery(entry.destination) || !Number.isFinite(Date.parse(entry.importedAt)))
      throw Error('Invalid pending image-import entry');
    events.add(entry.eventId);
  }
  return value;
}
function validateInventory(value) {
  if (value?.version !== 1 || !Array.isArray(value.preparedIds) || !value.profile
    || value.preparedIds.some(id => !imageId(id)) || new Set(value.preparedIds).size !== value.preparedIds.length)
    throw Error('Invalid prepared-image inventory; restore the verified repository inventory');
  return value;
}
async function readJson(filename, io = fs, missing) {
  try { return JSON.parse(await io.readFile(filename, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT' && missing !== undefined) return missing; throw error; }
}
const readPending = async (root, io = fs) => validatePending(await readJson(path.join(root, PENDING), io, {version: 1, entries: []}));
const readInventory = async (root, io = fs) => validateInventory(await readJson(path.join(root, INVENTORY), io));
async function writeJson(filename, value, io = fs) {
  const temporary = filename + '.' + crypto.randomUUID() + '.tmp';
  try {
    await io.writeFile(temporary, JSON.stringify(value, null, 2) + '\n', {encoding: 'utf8', flag: 'wx'});
    await io.rename(temporary, filename);
  } finally {
    try { await io.unlink(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
async function withImportStateLock(root, action, io = fs) {
  const filename = path.join(root, PENDING) + '.lock';
  let lock;
  try { lock = await io.open(filename, 'wx'); }
  catch (error) {
    if (error.code === 'EEXIST') throw Error('Image import state is being saved. Retry after the current import or build finishes.');
    throw error;
  }
  try { return await action(); }
  finally { await lock.close(); await io.unlink(filename); }
}
function appendImports(log, {addedIds, source, destination, now = new Date()}) {
  validatePending(log);
  if (!isPreparedGallery(destination)) return log;
  const entries = [...new Set(addedIds)].map(id => {
    if (!imageId(id)) throw Error('Invalid imported image ID');
    return {eventId: crypto.randomUUID(), imageId: id, importedAt: now.toISOString(), source, destination};
  });
  return validatePending({...log, entries: [...log.entries, ...entries]});
}
module.exports = {INVENTORY, PENDING, isPreparedGallery, validatePending, validateInventory,
  readPending, readInventory, writeJson, withImportStateLock, appendImports};
