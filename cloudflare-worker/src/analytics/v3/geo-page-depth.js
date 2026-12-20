const STATUS_ORDER = { new: 0, returning: 1, unknown: 2 };
const count = value => Math.max(0, Math.floor(Number(value) || 0));

// Anonymous visitor groups, not distinct URLs or a human/bot classification.
// Combining equal page counts keeps a city with many one-page visits compact.
export function summarizeGeoPageDepth(visitors = []) {
  const grouped = new Map();
  let pageViews = 0;
  let unrecordedSessions = 0;
  for (const visitor of visitors) {
    const status = Object.hasOwn(STATUS_ORDER, visitor.status) ? visitor.status : 'unknown';
    const entry = { status, pageViews: count(visitor.pageViews), sessions: count(visitor.sessions),
      unrecordedSessions: count(visitor.unrecordedSessions) };
    const key = JSON.stringify(entry);
    const group = grouped.get(key) || { ...entry, visitors: 0 };
    group.visitors += 1;
    grouped.set(key, group);
    pageViews += entry.pageViews;
    unrecordedSessions += entry.unrecordedSessions;
  }
  const pageDepth = [...grouped.values()].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
    || b.pageViews - a.pageViews || b.sessions - a.sessions || a.unrecordedSessions - b.unrecordedSessions);
  return { pageViews, unrecordedSessions, pageDepth };
}
