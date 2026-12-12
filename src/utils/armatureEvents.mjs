export const ARMATURE_PATH = '/The-Armature-Beneath-the-Legends';
export const ARMATURE_WILD_WEST_PATH = '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West';
export const ARMATURE_MAGAZINE_URL = 'https://www.mtoutlaw.com/the-armature-beneath-the-legends/';
export const ARMATURE_ISSUE_URL = 'https://www.mtoutlaw.com/issue/winter-2027/';
export const ARMATURE_AOTW_URL = 'https://aotw.com/2026/02/painterly-photography/';

export const ARMATURE_ACTION_LABELS = Object.freeze({
  armature_widget_click: 'Widget to Armature page',
  armature_widget_press_click: 'Widget to Art of the West',
  armature_magazine_click: 'Armature to Mountain Outlaw',
  armature_internal_click: 'Armature to another K4 page',
});
export const ARMATURE_EVENT_TYPES = Object.freeze(Object.keys(ARMATURE_ACTION_LABELS));
export const ARMATURE_SUMMARY_LABELS = Object.freeze(['Article page views', ...Object.values(ARMATURE_ACTION_LABELS)]);

const pathKey = value => String(value || '').split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase() || '/';
const isArmature = value => pathKey(value) === pathKey(ARMATURE_PATH);
const widgetSource = value => pathKey(value) === '/' ? 'home'
  : pathKey(value) === pathKey(ARMATURE_WILD_WEST_PATH) ? 'wild_west' : null;
const isSiteUrl = (url, origin) => url.origin === origin || ['www.k4studios.com', 'k4studios.com'].includes(url.hostname);

/** @returns {{event: string, context: {galleryId: string, sourceLayer: string, trigger: string, pageType: 'landing'|'gallery'|'other'}} | null} */
export function describeArmatureClick({ href, sourcePath, origin, widgetPart, placement = 'article' }) {
  let url;
  try { url = new URL(href, new URL(sourcePath || '/', origin)); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol)) return null;

  const source = widgetSource(sourcePath);
  let event, target, sourceLayer;
  if (widgetPart && source) {
    if (['image', 'cta'].includes(widgetPart) && isSiteUrl(url, origin) && isArmature(url.pathname)) {
      event = 'armature_widget_click'; target = ARMATURE_PATH;
    } else if (widgetPart === 'aotw' && url.href === ARMATURE_AOTW_URL) {
      event = 'armature_widget_press_click'; target = ARMATURE_AOTW_URL;
    } else return null;
    sourceLayer = `armature_widget_${source}_${widgetPart}_v1`;
  } else if (isArmature(sourcePath)) {
    if ([ARMATURE_MAGAZINE_URL, ARMATURE_ISSUE_URL].includes(url.href)) {
      event = 'armature_magazine_click'; target = url.href;
    } else if (isSiteUrl(url, origin) && !isArmature(url.pathname)) {
      event = 'armature_internal_click'; target = url.pathname;
    } else return null;
    sourceLayer = `armature_page_${placement}_v1`;
  } else return null;

  return {
    event,
    context: {
      galleryId: target,
      sourceLayer,
      trigger: sourceLayer,
      pageType: source === 'home' ? 'landing' : source === 'wild_west' ? 'gallery' : 'other',
    },
  };
}

// Existing V3 dimensions: no raw-history dashboard query or schema migration.
export function getArmatureDimensions(row) {
  if (row.event_type === 'page_view' && isArmature(row.page)) {
    return [['armature_action', 'Article page views']];
  }
  const label = ARMATURE_ACTION_LABELS[row.event_type];
  if (!label) return [];
  const source = widgetSource(row.page);
  if (row.event_type.startsWith('armature_widget_')) {
    const part = row.source_layer?.match(/^armature_widget_(home|wild_west)_(image|cta|aotw)_v1$/);
    if (!source || !part || part[1] !== source) return [];
    const press = row.event_type === 'armature_widget_press_click';
    if (press ? part[2] !== 'aotw' || row.target_id !== ARMATURE_AOTW_URL
      : !['image', 'cta'].includes(part[2]) || !isArmature(row.target_id)) return [];
    const partLabel = { image: 'Image', cta: 'Explore button', aotw: 'Art of the West' }[part[2]];
    return [['armature_action', label], ['armature_widget_link', `${source === 'home' ? 'Homepage' : 'Wild West'}: ${partLabel}`]];
  }
  if (!isArmature(row.page)) return [];
  if (row.event_type === 'armature_magazine_click') {
    if (![ARMATURE_MAGAZINE_URL, ARMATURE_ISSUE_URL].includes(row.target_id)) return [];
    const placement = row.source_layer?.match(/^armature_page_(\w+)_v1$/)?.[1];
    const placements = {
      hero_image: 'Top magazine graphic', hero_article: 'Top article link', hero_issue: 'Winter 2027 issue link',
      finale_cta: 'Closing bar', finale_cover: 'Closing magazine cover',
    };
    return [['armature_action', label], ['armature_magazine_link', placements[placement]
      || (row.target_id === ARMATURE_ISSUE_URL ? 'Winter 2027 issue' : 'Mountain Outlaw article')]];
  }
  const destination = String(row.target_id || '').split(/[?#]/)[0];
  if (!destination.startsWith('/') || destination.startsWith('//') || isArmature(destination)) return [];
  return [['armature_action', label], ['armature_internal_destination', destination]];
}

export function getArmatureSummary(top) {
  return {
    actions: top('armature_action', 5),
    widgets: top('armature_widget_link', 6),
    magazineLinks: top('armature_magazine_link', 8),
    destinations: top('armature_internal_destination', 25),
  };
}
