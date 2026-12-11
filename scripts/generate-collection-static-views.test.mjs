import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { generateCollectionStaticViews } from './generate-collection-static-views.mjs';

test('a single-image theme at curated position zero gets a saved /all view', async () => {
  const temporaryRoot = path.resolve('tmp');
  fs.mkdirSync(temporaryRoot, {recursive: true});
  const root = fs.mkdtempSync(path.join(temporaryRoot, 'theme-static-view-'));
  try {
    fs.mkdirSync(path.join(root, 'src/pages/Galleries/Example'), {recursive: true});
    fs.mkdirSync(path.join(root, 'src/data'), {recursive: true});
    fs.writeFileSync(path.join(root, 'src/pages/Galleries/Example/all.astro'),
      'import { galleryData } from "@/data/example.mjs";\n<CommercialCollectionAllPage />');
    fs.writeFileSync(path.join(root, 'src/data/example.mjs'),
      'export const galleryData = [{id: "i-example", themes: {"single-image": 0}}];');
    const manifest = await generateCollectionStaticViews(root);
    assert.deepEqual(manifest.routes['/Galleries/Example/all'].themes, ['single-image']);
    assert.equal(fs.existsSync(path.join(root, 'src/data/collectionStaticViews.generated.json')), true);
  } finally {
    assert.ok(root.startsWith(temporaryRoot + path.sep));
    fs.rmSync(root, {recursive: true, force: true});
  }
});
