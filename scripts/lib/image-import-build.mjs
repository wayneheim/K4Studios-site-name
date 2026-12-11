import fs from 'node:fs/promises';
import path from 'node:path';
import state from '../../netlify/lib/image-import-state.cjs';

export function selectImportWork(images, inventory, pending) {
  state.validateInventory(inventory); state.validatePending(pending);
  const known = new Set(inventory.preparedIds);
  const logged = new Set(pending.entries.map(entry => entry.imageId));
  const newImages = images.filter(image => !known.has(image.id));
  const unlogged = newImages.filter(image => !logged.has(image.id));
  if (unlogged.length) throw Error('New gallery ImageKeys are absent from the importer log: ' + unlogged.map(image => image.id).join(', ') + '. Import them through EditorPro before building.');
  return {known, newImages};
}

// All network access lives in the injected new-image adapter. An unchanged
// catalog or a second-gallery import cannot even initialize cloud credentials.
export async function prepareImageImports({root, images, prepare, runId, profile, now = () => new Date()}) {
  const directory = path.join(root, '.netlify/image-imports');
  await fs.mkdir(directory, {recursive: true});
  const lockFile = path.join(directory, 'preparation.lock');
  let lock;
  try { lock = await fs.open(lockFile, 'wx'); }
  catch (error) {
    if (error.code === 'EEXIST') throw Error('Another image-import build is running. Retry when it finishes.');
    throw error;
  }
  const started = performance.now();
  const report = {version: 1, runId, status: 'running', startedAt: now().toISOString(),
    mode: 'incremental-imports', preparedNow: [], r2ListRequests: 0};
  const reportFile = path.join(directory, 'build-result.json');
  const persist = () => state.writeJson(reportFile, {...report, seconds: (performance.now() - started) / 1000});
  try {
    await persist();
    const snapshot = await state.withImportStateLock(root, async () => ({inventory: await state.readInventory(root), pending: await state.readPending(root)}));
    if (snapshot.inventory.profile !== profile) throw Error('Image conversion profile changed. Run an explicit catalog migration before trusting the prepared-image inventory.');
    const {known, newImages} = selectImportWork(images, snapshot.inventory, snapshot.pending);
    report.catalogImages = images.length;
    report.trustedImages = images.length - newImages.length;
    report.pendingAtStart = snapshot.pending.entries.length;
    for (const image of newImages) {
      if (image.galleries?.some(gallery => /^\/?Other\/Expeditions(?:\/|$)/i.test(gallery))) throw Error('Expedition import preparation is forbidden');
      const result = await prepare(image);
      if (result?.verified !== true || !result.readiness?.variants || !/^[a-f0-9]{32}$/.test(result.readiness.checksum || ''))
        throw Error('New image verification incomplete: ' + image.id);
      // Assets survive a failed HTML build/deploy. Remember preparation now,
      // but leave the pending publication events until production succeeds.
      await state.withImportStateLock(root, async () => {
        const inventory = await state.readInventory(root);
        const file = path.join(root, 'src/data/imageDeliveryReady.json');
        const readiness = JSON.parse(await fs.readFile(file, 'utf8'));
        readiness.images ??= {};
        readiness.images[image.id] = result.readiness;
        // Readiness is saved first: an interrupted update never marks an ID
        // prepared before its build-time URL selection metadata exists.
        await state.writeJson(file, readiness);
        inventory.preparedIds = [...new Set([...inventory.preparedIds, image.id])].sort();
        inventory.lastPreparedAt = now().toISOString();
        await state.writeJson(path.join(root, state.INVENTORY), inventory);
      });
      known.add(image.id);
      report.preparedNow.push(image.id);
      await persist();
    }
    report.eventIds = snapshot.pending.entries.filter(entry => known.has(entry.imageId)).map(entry => entry.eventId);
    report.deferredEventIds = snapshot.pending.entries.filter(entry => !known.has(entry.imageId)).map(entry => entry.eventId);
    report.status = 'passed'; report.completedAt = now().toISOString(); await persist();
    return report;
  } catch (error) {
    report.status = 'failed'; report.error = error.message; await persist(); throw error;
  } finally { await lock.close(); await fs.unlink(lockFile); }
}

export async function auditImageImportBuild(root, runId, {images = []} = {}) {
  const report = JSON.parse(await fs.readFile(path.join(root, '.netlify/image-imports/build-result.json'), 'utf8'));
  if (report.status !== 'passed' || report.runId !== runId) throw Error('Current build has no successful image-import preparation record');
  const inventory = await state.readInventory(root), known = new Set(inventory.preparedIds);
  const readiness = JSON.parse(await fs.readFile(path.join(root, 'src/data/imageDeliveryReady.json'), 'utf8'));
  for (const id of new Set([...report.preparedNow, ...images.map(image => image.id)])) {
    if (!known.has(id) || !readiness.images?.[id]) throw Error('Prepared image metadata missing: ' + id);
  }
  return report;
}

export async function sealImageImportRelease(root, pipeline) {
  if (pipeline.status !== 'passed') throw Error('Cannot seal image imports for a failed build');
  const report = await auditImageImportBuild(root, pipeline.runId);
  await state.writeJson(path.join(root, '.netlify/image-imports/release.json'), {
    version: 1, runId: pipeline.runId, completedAt: pipeline.completedAt, eventIds: report.eventIds,
  });
}

// Called only after the production deploy AND existing release-cache purge
// succeed. New imports made after the build snapshot always stay pending.
export async function checkImageImportRelease(root) {
  const directory = path.join(root, '.netlify/image-imports');
  const receipt = JSON.parse(await fs.readFile(path.join(directory, 'release.json'), 'utf8'));
  const pipeline = JSON.parse(await fs.readFile(path.join(root, '.netlify/build-pipeline.json'), 'utf8'));
  if (pipeline.status !== 'passed' || receipt.runId !== pipeline.runId || receipt.completedAt !== pipeline.completedAt)
    throw Error('Image-import release receipt does not match the successful build; pending imports retained');
  const report = await auditImageImportBuild(root, pipeline.runId);
  if (JSON.stringify(receipt.eventIds) !== JSON.stringify(report.eventIds)) throw Error('Image-import release receipt changed; pending imports retained');
  return receipt;
}

export async function acknowledgeImageImportRelease(root) {
  const directory = path.join(root, '.netlify/image-imports');
  const receipt = await checkImageImportRelease(root);
  return state.withImportStateLock(root, async () => {
    const pending = await state.readPending(root), events = new Set(receipt.eventIds);
    const completed = pending.entries.filter(entry => events.has(entry.eventId));
    // Save the receipt history before removing anything. Re-running a failed
    // acknowledgement is safe and cannot remove unrelated/newer events.
    await state.writeJson(path.join(directory, 'last-published.json'), {...receipt, acknowledgedAt: new Date().toISOString(), entries: completed});
    await state.writeJson(path.join(root, state.PENDING), {...pending, entries: pending.entries.filter(entry => !events.has(entry.eventId))});
    return {acknowledged: completed.length, remaining: pending.entries.length - completed.length};
  });
}
