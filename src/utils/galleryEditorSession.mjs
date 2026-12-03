const key = (path) => `k4-editor:session:${path}`;

function fieldValue(item, field) {
  if (field === 'collectorNotes' || field === 'notes') return item?.collectorNotes ?? item?.notes ?? '';
  if (field === 'tags' || field === 'keywords') return item?.tags ?? item?.keywords ?? [];
  if (field === 'noSketch') return item?.noSketch === true;
  if (field === 'status') return item?.status || 'active';
  return item?.[field];
}

export function reconcilePendingEdits(freshData, pending = []) {
  const byId = new Map(freshData.map(item => [item.id, item]));
  return pending.flatMap(edit => {
    const fresh = byId.get(edit.id);
    if (!fresh) return [];
    const merged = { ...fresh, ...edit.values };
    const differs = field => JSON.stringify(fieldValue(merged, field)) !== JSON.stringify(fieldValue(fresh, field));
    const values = Object.fromEntries(Object.entries(edit.values).filter(([field]) => differs(field)));
    if (!Object.keys(values).length) return [];
    return [{ ...edit, values, dirtyFields: (edit.dirtyFields || []).filter(differs) }];
  });
}

export function readEditorSession(storage, path) {
  try {
    const session = JSON.parse(storage.getItem(key(path)));
    return session?.selectedPath === path ? session : null;
  } catch { return null; }
}

export function writeEditorSession(storage, path, state) {
  try {
    storage.setItem(key(path), JSON.stringify({ ...state, selectedPath: path }));
  } catch {}
}

// Store only pending changes. Fresh disk/registry values still win for untouched
// fields, and a removed record must never be resurrected by a browser draft.
export function capturePendingEdits(data, baselines, dirtyIds, dirtyFields) {
  return data.filter(item => dirtyIds.has(item.id)).map(item => {
    const baseline = baselines.get(item.id) || {};
    const fields = new Set(dirtyFields.get(item.id) || []);
    const values = {};
    for (const field of Object.keys(item)) {
      if (field === 'id' || field.startsWith('_')) continue;
      if (fields.has(field) || JSON.stringify(item[field]) !== JSON.stringify(baseline[field])) {
        values[field] = item[field];
      }
    }
    return { id: item.id, values, dirtyFields: [...fields] };
  });
}

export function restorePendingEdits(freshData, pending = []) {
  const byId = new Map(pending.map(edit => [edit.id, edit.values]));
  return freshData.map(item => byId.has(item.id) ? { ...item, ...byId.get(item.id) } : item);
}
