const SWAP_FIELDS = ['title', 'description', 'alt', 'keywords', 'story', 'notes'];

// Edit one canonical value for each field, including older field aliases.
export function createSwapperDraft(item) {
  const { collectorNotes, tags, ...draft } = item;
  const keywords = item.keywords ?? tags ?? [];
  return {
    ...draft,
    notes: collectorNotes ?? item.notes ?? '',
    keywords: Array.isArray(keywords) ? [...keywords] : String(keywords).split(',').map(s => s.trim()).filter(Boolean),
  };
}

export function buildDataSwapRequest(datasetPath, pair, originals) {
  const records = [pair.a, pair.b];
  if (!datasetPath || records.some(item => !item?.id) || records[0].id.toLowerCase() === records[1].id.toLowerCase()) {
    throw new Error('Select two different images before saving.');
  }
  const edits = records.map(item => {
    const original = originals.find(original => original.id === item.id);
    if (!original) throw new Error(`The original image ${item.id} is missing. Reopen Adjust Data.`);
    const before = createSwapperDraft(original);
    const patch = {};
    for (const field of SWAP_FIELDS) {
      const value = item[field] ?? (field === 'keywords' ? [] : '');
      if (JSON.stringify(value) !== JSON.stringify(before[field] ?? '')) patch[field] = value;
    }
    return { id: item.id, patch };
  });
  return { action: 'saveEditorBatch', datasetPath: datasetPath.replace(/^\//, ''), edits };
}

export async function saveDataSwap(request, fetcher = fetch) {
  const response = await fetcher('/.netlify/functions/updateGalleryItem', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
  });
  const text = await response.text();
  let result;
  try { result = JSON.parse(text); } catch { /* Report non-JSON endpoint errors below. */ }
  if (!response.ok) throw new Error(result?.error || text || 'Unable to save the adjustment.');
  const ids = result?.savedIds;
  if (result?.verified !== true || !Array.isArray(ids) || ids.length !== request.edits.length ||
      request.edits.some(edit => !ids.includes(edit.id))) {
    throw new Error('The server did not confirm both images. Your adjustment is still open; retry saving.');
  }
  return result;
}
