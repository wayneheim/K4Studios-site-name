import { WAYNE_PICKS_CONTROL } from '../data/themes/collectionControls.mjs';

// Favorites lead every gallery. Real themes follow without reserved empty rows.
export function buildCollectionThemeGrid(themes, picks, { favoritesLast = false } = {}) {
  const entries = [
    { ...WAYNE_PICKS_CONTROL, kind: 'picks', count: picks.imageIds.length, source: picks.source },
    ...themes.map((theme, index) => ({ ...theme, kind: 'theme', slot: index + 2 })),
  ];
  return favoritesLast
    ? [...entries.slice(1), entries[0]].map((entry, index) => ({...entry, slot: index + 1}))
    : entries;
}

// Only finish the final occupied row at each responsive column count.
// These decorative cells never become buttons or create a fully empty row.
export function getCollectionThemeGridFillers(entryCount) {
  const remaining = columns => (columns - entryCount % columns) % columns;
  return Array.from({length: 5}, (_, index) => ({
    desktop: index < remaining(6), tablet: index < remaining(4), mobile: index < remaining(2),
  })).filter(filler => filler.desktop || filler.tablet || filler.mobile);
}
