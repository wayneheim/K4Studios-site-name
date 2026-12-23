import { SHOPPING_STAGES, shoppingCounts, shoppingTotal } from './shopping.js';
import { renderOpenOrdersButton } from '../orders/renderer.js';
import { renderImageManagerControl } from '../images/renderer.js';
import { renderCollectionFilters } from './collection-controls.js';
import { renderArmaturePanel } from './armature-panel.js';
import { entryNavigationCategory, compareEntryNavigationRows } from './entry-engagement.js';

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatNumber(value) { return Number(value || 0).toLocaleString('en-US'); }

function renderRetention(status) {
  if(!status)return '';
  const bytes=Number.isFinite(status.sizeBytes)?status.sizeBytes:NaN,cap=500000000;
  const storage=Number.isFinite(bytes)?`${(bytes/1e6).toFixed(2)} MB used · ${(Math.max(0,cap-bytes)/1e6).toFixed(2)} MB free`:'Storage reading unavailable';
  const budget=status.budget;
  const time=value=>value?escapeHtml(new Date(value).toLocaleString('en-US',{timeZone:'America/New_York'}))+' ET':'Not yet';
  return `<details class="system retention-panel"><summary>Database cleanup · ${escapeHtml(status.status || 'Waiting for verification')}</summary>
    <p${bytes>=450000000?' class="error"':''}>${escapeHtml(storage)}${bytes>=450000000?' · Above 90% storage warning level':''}</p>${Number.isFinite(bytes)?`<progress aria-label="Database storage used" max="${cap}" value="${bytes}"></progress>`:''}
    <p class="fineprint">Last scheduled/manual check: ${time(status.checkedAt)}${status.stale?' · Check is overdue or has not run':''}<br>Last verified cleanup: ${time(status.lastSuccess)}<br>Next scheduled usage check: ${time(status.nextCheck)}</p>
    ${status.deferUntil?'<p class="fineprint">Regular runs wait for the saved retry time. The final check can reevaluate a budget pause that ends at midnight UTC.</p>':''}
    <p>Today’s reserved maintenance writes: <strong>${formatNumber(status.ledger?.writes_reserved)}</strong>${budget?` / ${formatNumber(budget.cap)} regular-run daily ceiling`:''} · Rows removed by this job: ${formatNumber(status.ledger?.deleted_rows)}</p>
    ${budget?`<p class="fineprint">Regular runs use at most 75% of normally unused writes and keep ${formatNumber(budget.reserve)} extra writes in reserve. Latest account usage: ${formatNumber(budget.accountWrites)} writes, checked ${time(status.lastUsage?.checkedAt)}. Reported usage and today’s cleanup reservations both count for safety.</p>`:''}
    <p class="fineprint">The 23:58 UTC check sets aside 5,000 extra writes for reporting lag and live traffic, then can use up to 95% of the estimated remainder within the one-batch limit.</p>
    <p class="fineprint">Only detail outside the last 30 Eastern calendar days is eligible. IP/visitor identities are retained. Private backups are verified before deletion and expire after 90 days. One small batch per hourly run protects the Free plan’s CPU limit; the write ceiling is not a target. Missing usage, low headroom, or a failed backup pauses deletion.</p>
    <p class="fineprint">Archive attempts today: ${formatNumber(status.ledger?.archive_batches)} · Reserved archive bytes: ${formatNumber(status.ledger?.archive_bytes)} · Retention reads reserved: ${formatNumber(status.ledger?.reads_reserved)} / 250,000.${status.hasPending?' An interrupted archive is waiting for safe recovery.':''}</p>
    <button id="run-retention" type="button"${status.configured&&!status.deferUntil?'':' disabled'}>Run one cleanup batch now</button> <span id="retention-result" role="status"></span>
  </details>`;
}

function compactPathLabel(value, maxLength = 0) {
  const path = String(value || '');
  const facingHistory = '/Facing-History';
  const facingIndex = path.indexOf(facingHistory);
  let compact = path;
  if (facingIndex >= 0) compact = path.slice(facingIndex);
  else if (path.startsWith('/Galleries/Painterly-Fine-Art-Photography')) {
    compact = path.replace('/Galleries/Painterly-Fine-Art-Photography', '/Painterly');
  } else if (path.startsWith('/Galleries/Fine-Art-Photography')) {
    compact = path.replace('/Galleries/Fine-Art-Photography', '/Fine-Art');
  }
  return maxLength > 1 && compact.length > maxLength
    ? `…${compact.slice(-(maxLength - 1))}`
    : compact;
}

function renderCards(counts, window, visitorMix) {
  const cards = [
    ['Visitors', counts?.visitors], ['Sessions', counts?.sessions], ['Page loads', counts?.page_views],
    ['Image views', counts?.image_views], ['Engaged sessions', counts?.engaged_sessions],
    ['Pricing opens', counts?.pricing_opens, 'pricing-opened']
  ];
  if (window?.key === 'today' || window?.key === 'yesterday') {
    const newVisitors = Number(visitorMix?.newVisitors || 0);
    const returningVisitors = Number(visitorMix?.returningVisitors || 0);
    const classified = newVisitors + returningVisitors;
    let mixCard = ['Visitor mix', '—', 'visitor-mix-unavailable'];
    if (classified > 0 && newVisitors === returningVisitors) {
      mixCard = ['Even split', '50%', 'visitor-mix-even'];
    } else if (classified > 0 && newVisitors > returningVisitors) {
      mixCard = ['New', `${Math.round((newVisitors / classified) * 100)}%`, 'visitor-mix-new'];
    } else if (classified > 0) {
      mixCard = ['Returning', `${Math.round((returningVisitors / classified) * 100)}%`, 'visitor-mix-returning'];
    }
    cards.splice(1, 0, mixCard);
  }
  return cards.map(([label, value, className = '']) => `<article class="card${className ? ` ${className}` : ''}"><span>${label}</span><strong>${typeof value === 'number' ? formatNumber(value) : value}</strong></article>`).join('');
}

function renderVisitorMixBreakdown(visitorMix, window) {
  if (!['7d', '30d'].includes(window?.key)) return '';
  const newVisitors = Number(visitorMix?.newVisitors || 0);
  const returningVisitors = Number(visitorMix?.returningVisitors || 0);
  const unknownVisitors = Number(visitorMix?.unknownVisitors || 0);
  const classified = newVisitors + returningVisitors;
  const share = (value) => classified > 0 ? `${Math.round((value / classified) * 100)}%` : '—';
  const rows = visitorMix?.daily?.length ? visitorMix.daily.map((row) => {
    const rowNew = Number(row.newVisitors || 0);
    const rowReturning = Number(row.returningVisitors || 0);
    const rowClassified = rowNew + rowReturning;
    let leader = '—';
    let leaderClass = '';
    if (rowClassified > 0 && rowNew === rowReturning) {
      leader = 'Even 50%';
      leaderClass = 'mix-even';
    } else if (rowClassified > 0 && rowNew > rowReturning) {
      leader = `New ${Math.round((rowNew / rowClassified) * 100)}%`;
      leaderClass = 'mix-new';
    } else if (rowClassified > 0) {
      leader = `Returning ${Math.round((rowReturning / rowClassified) * 100)}%`;
      leaderClass = 'mix-returning';
    }
    return `<tr><td>${escapeHtml(row.day)}</td><td class="mix-new">${formatNumber(rowNew)}</td><td class="mix-returning">${formatNumber(rowReturning)}</td><td class="${leaderClass}">${leader}</td></tr>`;
  }).join('') : '<tr><td colspan="4" class="empty">No classified visitor activity in this window.</td></tr>';
  const unknownNote = unknownVisitors > 0
    ? `<p class="fineprint">${formatNumber(unknownVisitors)} ${unknownVisitors === 1 ? 'visitor is' : 'visitors are'} not classified because the visit predates this measurement.</p>`
    : '';
  return `<section class="panel visitor-mix-breakdown"><h2>New vs. returning visitors</h2><div class="visitor-mix-totals"><div class="mix-new"><span>New</span><strong>${formatNumber(newVisitors)}</strong><b>${share(newVisitors)}</b></div><div class="mix-returning"><span>Returning</span><strong>${formatNumber(returningVisitors)}</strong><b>${share(returningVisitors)}</b></div></div><table><thead><tr><th>Date</th><th>New</th><th>Returning</th><th>Leading</th></tr></thead><tbody>${rows}</tbody></table>${unknownNote}</section>`;
}

function renderTable(title, rows, { linkPaths = false, accent = '' } = {}) {
  const body = rows?.length
    ? rows.map((row) => {
      const label = String(row.label || '');
      const displayLabel = linkPaths ? compactPathLabel(label) : label;
      const linkedLabel = linkPaths && label.startsWith('/')
        ? `<a class="page-link" href="https://www.k4studios.com${escapeHtml(label)}" target="_blank" rel="noopener noreferrer">${escapeHtml(displayLabel)}</a>`
        : escapeHtml(displayLabel);
      return `<tr><td title="${escapeHtml(label)}">${linkedLabel}</td><td>${formatNumber(row.count)}</td></tr>`;
    }).join('')
    : '<tr><td colspan="2" class="empty">No activity in this window.</td></tr>';
  return `<section class="panel${accent ? ` accent-${escapeHtml(accent)}` : ''}"><h2>${escapeHtml(title)}</h2><table><tbody>${body}</tbody></table></section>`;
}

function engagementBadge(average, title) {
  const level = average == null ? 'unknown' : average < 1.5 ? 'low' : average < 2.5 ? 'medium' : 'high';
  const text = average == null ? '&mdash;' : `${average.toFixed(1)}&#9733;`;
  return `<span class="entry-grade grade-${level}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">${text}</span>`;
}

export function renderEntryVisits(visits) {
  if (!visits?.length) return '<p class="empty">No recorded visits in this window.</p>';
  const dateFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York',
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
  return visits.map((visit) => {
    const rawStamp = String(visit.startedAt || '').replace(' ', 'T');
    const stamp = rawStamp ? new Date(/[zZ]|[+-]\d\d:\d\d$/.test(rawStamp) ? rawStamp : `${rawStamp}Z`) : null;
    const when = stamp && Number.isFinite(stamp.getTime()) ? dateFormatter.format(stamp) : `${visit.day} (time unavailable)`;
    const time = visit.visibleMs == null ? 'Unknown' : `${(visit.visibleMs / 1000).toFixed(1)}s`;
    const scroll = visit.scrollDepth == null ? 'Unknown / not measured' : `${visit.scrollDepth}%`;
    const actions = visit.interactions?.length ? visit.interactions.join(', ') : 'None recorded';
    const gradeTitle = visit.grade == null ? 'Unknown engagement' : `Engagement ${visit.grade} of 3`;
    const timeLabel = visit.timingSource === 'legacy-validated' ? 'Visible time (legacy)' : 'Visible time';
    const pageLoads = Number(visit.pageViews || 0) > 0 ? formatNumber(visit.pageViews) : 'Unrecorded';
    return `<article class="entry-visit"><div class="entry-visit-heading">${engagementBadge(visit.grade, gradeTitle)}<strong>${escapeHtml(when)}</strong><span>${escapeHtml(visit.source)} &middot; ${escapeHtml(visit.device)}</span></div><div class="entry-visit-metrics"><span>Page loads: <b>${pageLoads}</b></span><span>${timeLabel}: <b>${time}</b></span><span>Scroll: <b>${scroll}</b></span><span>Actions: <b>${escapeHtml(actions)}</b></span><span>Continued: ${visit.continued ? 'Yes' : 'No'} &middot; Chapter: ${visit.chapter ? 'Yes' : 'No'}</span></div></article>`;
  }).join('');
}

function renderEntryNavigation(rows) {
  const percent = (count, total) => total > 0 ? `${Math.round((count / total) * 100)}%` : '0%';
  const body = rows?.length ? [...rows].sort(compareEntryNavigationRows).map((row, index) => {
    const label = String(row.label || '');
    const category = entryNavigationCategory(row);
    const stalledClass = category === 'measured-stop' ? ' class="entry-navigation-measured"'
      : category === 'unmeasured-stop' ? ' class="entry-navigation-zero"' : '';
    const displayLabel = compactPathLabel(label);
    const linkedLabel = label.startsWith('/')
      ? `<a class="page-link" href="https://www.k4studios.com${escapeHtml(label)}" target="_blank" rel="noopener noreferrer">${escapeHtml(displayLabel)}</a>`
      : escapeHtml(displayLabel);
    const graded = Number(row.graded || 0);
    const average = graded ? Number(row.gradeTotal || 0) / graded : null;
    const title = `${average == null ? 'Unknown engagement' : `Average engagement ${average.toFixed(1)} of 3`}; ${graded} of ${row.entries} visits graded; ${Number(row.entries) - graded} unknown. Engagement evidence, not human probability.`;
    return `<tr${stalledClass}><td title="${escapeHtml(label)}"><div class="entry-label"><button type="button" class="entry-expand" aria-expanded="false" aria-controls="entry-visits-${index}" aria-label="Show visits for ${escapeHtml(label)}" data-entry-path="${escapeHtml(label)}">+</button>${linkedLabel}${engagementBadge(average, title)}</div></td><td>${formatNumber(row.entries)}</td><td title="${formatNumber(row.continued)} of ${formatNumber(row.entries)} entry sessions">${percent(row.continued, row.entries)}</td><td title="${formatNumber(row.chapters)} of ${formatNumber(row.entries)} entry sessions">${percent(row.chapters, row.entries)}</td></tr><tr id="entry-visits-${index}" class="entry-detail-row" hidden><td colspan="4"><div class="entry-visit-list" aria-live="polite"></div><button type="button" class="entry-load-more" hidden>Load more visits</button></td></tr>`;
  }).join('') : '<tr><td colspan="4" class="empty">No entry navigation activity in this window.</td></tr>';
  return `<section class="panel accent-entry entry-navigation"><h2>Top 25 Entry Navigation</h2><p class="entry-row-legend">Row order: <span class="entry-row-white">white</span> &middot; <span class="entry-row-gray">gray: scored, no continuation</span> &middot; <span class="entry-row-pink">pink: unscored stop</span></p><table><colgroup><col><col class="entries-col"><col class="continued-col"><col class="chapter-col"></colgroup><thead><tr><th>Entry page</th><th>Entries</th><th title="Sessions with at least two tracked page loads, including reloads; not necessarily different pages">Continued</th><th title="Sessions that reached a chapter view, including direct chapter entries">Chapter</th></tr></thead><tbody>${body}</tbody></table><p class="entry-grade-legend">Engagement: <span class="grade-low">1 limited</span> &middot; <span class="grade-medium">2 browsing</span> &middot; <span class="grade-high">3 strong</span> &middot; &mdash; unknown. Average excludes unknown visits. Unknown means engagement was not measured, not that the visit was a bot. Expand + for details.</p></section>`;
}

function renderOimDomainFunnel(rows) {
  const domains = [
    'one-image-movie.com',
    'one-image-movies.com',
    'one-imagemovie.com',
    'one-imagemovies.com',
    'oneimagemovie.com',
    'oneimagemovies.com'
  ];
  const activity = new Map((rows || []).map((row) => [row.label, row]));
  const domainRows = domains.map((label) => activity.get(label) || ({ label, entries: 0, continued: 0, chapters: 0 }));
  const percent = (count, total) => total > 0 ? `${Math.round((count / total) * 100)}%` : '0%';
  const body = domainRows.map((row) => `
    <tr><td>${escapeHtml(row.label)}</td><td>${formatNumber(row.entries)}</td><td title="${formatNumber(row.continued)} of ${formatNumber(row.entries)} vanity-domain sessions">${percent(row.continued, row.entries)}</td><td title="${formatNumber(row.chapters)} of ${formatNumber(row.entries)} vanity-domain sessions">${percent(row.chapters, row.entries)}</td></tr>
  `).join('');
  const hasActivity = domainRows.some((row) => Number(row.entries) > 0 || Number(row.continued) > 0 || Number(row.chapters) > 0);
  return `<details class="panel accent-entry entry-navigation oim-domain-funnel"${hasActivity ? ' open' : ''}><summary>One-Image Movie Domain Journey${hasActivity ? '' : '<span class="oim-empty">No recorded activity</span>'}</summary><div class="oim-body"><p class="sub">Each forwarded domain, followed through the site within the same session.</p><table><colgroup><col><col class="entries-col"><col class="continued-col"><col class="chapter-col"></colgroup><thead><tr><th>Forwarded domain</th><th>Entries</th><th title="Sessions with at least two tracked page loads">Continued</th><th title="Sessions that reached a chapter view">Chapter</th></tr></thead><tbody>${body}</tbody></table></div></details>`;
}

const DEVICE_ORDER = ['Windows', 'Mac', 'Apple mobile', 'Android', 'Other'];
const DEVICE_ICONS = { Windows: 'WIN', Mac: 'MAC', 'Apple mobile': 'IOS', Android: 'AND', Other: '---' };
const DEVICE_CLASSES = { Windows: 'windows', Mac: 'mac', 'Apple mobile': 'apple-mobile', Android: 'android', Other: 'other' };

function renderDevices(title, rows) {
  const counts = new Map((rows || []).map((row) => [row.label, Number(row.count || 0)]));
  const ordered = DEVICE_ORDER.map((label) => ({ label, count: counts.get(label) || 0 }));
  const total = ordered.reduce((sum, row) => sum + row.count, 0);
  const body = total ? ordered.map((row) => {
    const percentage = (row.count / total) * 100;
    return `<tr class="device-${DEVICE_CLASSES[row.label]}"><td><span class="device-icon">${DEVICE_ICONS[row.label]}</span>${escapeHtml(row.label)}</td><td>${formatNumber(row.count)}</td><td>${percentage.toFixed(percentage < 10 ? 1 : 0)}%</td></tr>`;
  }).join('') : '<tr><td colspan="3" class="empty">No activity in this window.</td></tr>';
  return `<section class="panel device-panel"><h2>${escapeHtml(title)}</h2><table><thead><tr><th>Device</th><th>Visitors</th><th>Share</th></tr></thead><tbody>${body}</tbody></table></section>`;
}

const US_STATE_NAMES = [
  'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut',
  'Delaware', 'District of Columbia', 'Florida', 'Georgia', 'Hawaii', 'Idaho',
  'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine',
  'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri',
  'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico',
  'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon',
  'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee',
  'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia',
  'Wisconsin', 'Wyoming', 'Puerto Rico'
];
const US_STATES = new Set(US_STATE_NAMES);
const COUNTRY_NAMES = typeof Intl.DisplayNames === 'function'
  ? new Intl.DisplayNames(['en'], { type: 'region' })
  : null;

function parseGeoLabel(value) {
  const label = String(value || '').trim() || 'Unknown location';
  const parts = label.split(',').map((part) => part.trim()).filter(Boolean);
  const possibleCountry = parts.at(-1)?.toUpperCase();
  const hasCountry = /^[A-Z]{2}$/.test(possibleCountry || '');
  let countryCode = hasCountry ? possibleCountry : null;
  let region = hasCountry ? (parts.length > 1 ? parts.at(-2) : null) : (parts.length > 1 ? parts.at(-1) : null);

  // Legacy V3 labels omitted US when a state was present. This preserves
  // correct grouping until the disposable 30-day rollups are regenerated.
  if (!countryCode && US_STATES.has(region)) countryCode = 'US';
  if (!countryCode) countryCode = 'ZZ';
  if (countryCode !== 'US') region = null;

  const countryName = countryCode === 'ZZ'
    ? 'International / other'
    : (COUNTRY_NAMES?.of(countryCode) || countryCode);
  const displayParts = [...parts];
  if (hasCountry) displayParts.pop();
  if (countryCode === 'US' && displayParts.length > 1 && displayParts.at(-1) === region) displayParts.pop();
  return { label, displayLabel: displayParts.join(', ') || label, countryCode, countryName, region: region || 'Unknown state' };
}

function stateColor(state) {
  const stateIndex = US_STATE_NAMES.indexOf(state);
  const index = stateIndex >= 0 ? stateIndex : US_STATE_NAMES.length;
  // Golden-angle spacing gives every state a stable, distinct hue.
  return `hsl(${Math.round((index * 137.508) % 360)} 48% 64%)`;
}

function renderGeoShopping(row) {
  const counts = shoppingCounts(row.shoppingEvents);
  const total = shoppingTotal(counts);
  if (!total) return '';
  const stages = SHOPPING_STAGES.filter(stage => counts[stage.event] > 0);
  const furthest = stages.find(stage => stage.event === 'native_order_complete') || stages.at(-1);
  const description = 'Furthest recorded shopping step: ' + furthest.label + '; ' + total + ' recorded funnel events. Show shopping activity.';
  return '<details class="geo-overflow geo-shopping"><summary style="color:' + furthest.color + ';font-weight:700" title="' + escapeHtml(description) + '" aria-label="' + escapeHtml(description) + '">$</summary><div class="geo-visitor-popover"><strong>' + escapeHtml(row.displayLabel) + '</strong><p>' + formatNumber(total) + ' cart / checkout events' + (row.shoppingVisitors ? ' from ' + formatNumber(row.shoppingVisitors) + ' visitors' : '') + '. Cart activity alone is not a completed order.</p>' + '<p>Color reflects only the events listed below. Furthest recorded step: <b>' + escapeHtml(furthest.label) + '</b>.</p>' + stages.map(stage => '<div class="geo-visitor-group"><span style="color:' + stage.color + '">' + escapeHtml(stage.label) + ' (' + formatNumber(counts[stage.event]) + ')</span><span class="geo-full-stars" style="color:' + stage.color + '" data-dollar-count="' + counts[stage.event] + '" aria-hidden="true"></span></div>').join('') + '</div></details>';
}

function renderGeoVisitors(row) {
  const count = Math.max(0, Math.floor(Number(row.count || 0)));
  const newVisitors = Math.min(count, Math.max(0, Math.floor(Number(row.visitorMix?.newVisitors || 0))));
  const returningVisitors = Math.min(count - newVisitors, Math.max(0, Math.floor(Number(row.visitorMix?.returningVisitors || 0))));
  const unknownVisitors = count - newVisitors - returningVisitors;
  const groups = [['new', 'New', newVisitors], ['returning', 'Returning', returningVisitors], ['unknown', 'Unknown', unknownVisitors]];
  let remaining = 5;
  const preview = groups.map(([status, label, total]) => {
    const shown = Math.min(remaining, total);
    remaining -= shown;
    return `<span class="geo-stars geo-stars-${status}" aria-hidden="true">${'&#9733;'.repeat(shown)}</span>`;
  }).join('');
  const description = `${newVisitors} new, ${returningVisitors} returning, ${unknownVisitors} unknown; ${count} distinct visitors`;
  const shoppingBadge = renderGeoShopping(row);
  const popup = count > 5 ? `<details class="geo-overflow"><summary aria-label="Show all ${count} visitors: ${escapeHtml(description)}">+</summary><div class="geo-visitor-popover"><strong>${escapeHtml(row.displayLabel)}</strong><p>${formatNumber(count)} distinct visitors in this period</p>${groups.filter(([, , total]) => total > 0).map(([status, label, total]) => `<div class="geo-visitor-group"><span class="geo-stars-${status}">${label} (${formatNumber(total)})</span><span class="geo-full-stars geo-stars-${status}" data-star-count="${total}" aria-hidden="true"></span></div>`).join('')}</div></details>` : '';
  return `<span class="geo-location-name">${escapeHtml(row.displayLabel)}</span>${shoppingBadge}<span class="geo-visitor-mix" title="${escapeHtml(description)}"><span class="geo-star-preview" role="img" aria-label="${escapeHtml(description)}">${preview}</span>${popup}</span>`;
}

function geoPageLabel(row) {
  const pages = Number(row.pageViews || 0);
  return pages > 0 ? `${formatNumber(pages)}${Number(row.unrecordedSessions || 0) > 0 ? '+' : ''}` : '&mdash;';
}

function renderGeoPageViews(row) {
  if (!row.pageDepth?.length) return '<td class="geo-page-views" title="Page-load counts were not recorded">&mdash;</td>';
  const labels = { new: 'new', returning: 'returning', unknown: 'unclassified' };
  const groups = row.pageDepth.map(group => {
    const visitors = Number(group.visitors || 0), pages = Number(group.pageViews || 0);
    const pageLabel = pages > 0 ? `${formatNumber(pages)}${group.unrecordedSessions ? '+' : ''} page ${pages === 1 ? 'load' : 'loads'}${visitors > 1 ? ' each' : ''}` : 'Page loads unrecorded';
    const sessions = Number(group.sessions || 0);
    return `<div class="geo-page-group"><span class="geo-stars-${escapeHtml(group.status)}">${formatNumber(visitors)} ${labels[group.status] || 'unclassified'} ${visitors === 1 ? 'visitor' : 'visitors'}</span><b>${pageLabel}</b><small>${formatNumber(sessions)} ${sessions === 1 ? 'session' : 'sessions'}${visitors > 1 ? ' each' : ''}${group.unrecordedSessions ? `; ${formatNumber(group.unrecordedSessions)} without a page-load count` : ''}</small></div>`;
  }).join('');
  return `<td class="geo-page-views"><details class="geo-overflow geo-page-depth"><summary aria-label="Page loads per visitor in ${escapeHtml(row.displayLabel)}" title="Recorded page loads, including reloads. Open for counts per visitor.">${geoPageLabel(row)}</summary><div class="geo-visitor-popover"><strong>${escapeHtml(row.displayLabel)} &middot; page loads per visitor</strong><p>Counts cover the selected period and sessions attributed to this location.</p>${groups}<p>Page loads include reloads, not distinct pages. Counts alone do not establish a human visit.</p></div></details></td>`;
}

function renderGeography(title, rows, { imageViews = false } = {}) {
  if (!rows?.length) {
    const columns = imageViews ? 4 : 3;
    return `<section class="panel"><h2>${escapeHtml(title)}</h2><table class="geo-table"><tbody><tr><td colspan="${columns}" class="empty">No activity in this window.</td></tr></tbody></table></section>`;
  }

  const enriched = rows.map((row) => ({ ...row, ...parseGeoLabel(row.label) }));
  const countries = new Map();
  for (const row of enriched) {
    if (!countries.has(row.countryCode)) countries.set(row.countryCode, []);
    countries.get(row.countryCode).push(row);
  }
  const total = (items, field) => items.reduce((sum, row) => sum + Number(row[field] || 0), 0);
  const pageSummary = items => {
    const pages = total(items, 'pageViews');
    return pages > 0 ? `${formatNumber(pages)}${total(items, 'unrecordedSessions') ? '+' : ''} page ${pages === 1 ? 'load' : 'loads'}` : 'page loads unrecorded';
  };
  const columns = imageViews ? 4 : 3;
  const countryGroups = [...countries].sort((a, b) => {
    if (a[0] === 'US') return -1;
    if (b[0] === 'US') return 1;
    return (total(b[1], 'count') - total(a[1], 'count')) || a[1][0].countryName.localeCompare(b[1][0].countryName);
  });

  const body = countryGroups.map(([countryCode, countryRows]) => {
    const countryCount = total(countryRows, 'count');
    const countryImageViews = total(countryRows, 'imageViews');
    const countrySummary = imageViews
      ? `${formatNumber(countryCount)} ${countryCount === 1 ? 'viewer' : 'viewers'} · ${pageSummary(countryRows)} · ${formatNumber(countryImageViews)} ${countryImageViews === 1 ? 'image' : 'images'}`
      : `${formatNumber(countryCount)} ${countryCount === 1 ? 'visitor' : 'visitors'} · ${pageSummary(countryRows)}`;
    const countryHeader = `<tr class="geo-country"><th colspan="${columns}">${escapeHtml(countryRows[0].countryName)} <span class="geo-group-total">${countrySummary}</span></th></tr>`;
    if (countryCode !== 'US') {
      return countryHeader + countryRows.sort((a, b) => (b.count - a.count) || a.label.localeCompare(b.label))
        .map((row) => `<tr class="geo-row geo-international"><td title="${escapeHtml(row.label)}"><div class="geo-location">${renderGeoVisitors(row)}</div></td><td>${formatNumber(row.count)}</td>${renderGeoPageViews(row)}${imageViews ? `<td>${formatNumber(row.imageViews)}</td>` : ''}</tr>`).join('');
    }

    const states = new Map();
    for (const row of countryRows) {
      if (!states.has(row.region)) states.set(row.region, []);
      states.get(row.region).push(row);
    }
    return countryHeader + [...states].sort((a, b) => (total(b[1], 'count') - total(a[1], 'count')) || a[0].localeCompare(b[0]))
      .map(([state, stateRows]) => {
        const color = stateColor(state);
        const stateCount = total(stateRows, 'count');
        const stateImageViews = total(stateRows, 'imageViews');
        const stateSummary = imageViews
          ? `${formatNumber(stateCount)} ${stateCount === 1 ? 'viewer' : 'viewers'} · ${pageSummary(stateRows)} · ${formatNumber(stateImageViews)} ${stateImageViews === 1 ? 'image' : 'images'}`
          : `${formatNumber(stateCount)} ${stateCount === 1 ? 'visitor' : 'visitors'} · ${pageSummary(stateRows)}`;
        const stateHeader = `<tr class="geo-state" style="--state-color:${color}"><th colspan="${columns}">${escapeHtml(state)} <span class="geo-group-total">${stateSummary}</span></th></tr>`;
        const locations = stateRows.sort((a, b) => (b.count - a.count) || a.label.localeCompare(b.label))
          .map((row) => `<tr class="geo-row geo-us" style="--state-color:${color}"><td title="${escapeHtml(row.label)}"><div class="geo-location">${renderGeoVisitors(row)}</div></td><td>${formatNumber(row.count)}</td>${renderGeoPageViews(row)}${imageViews ? `<td>${formatNumber(row.imageViews)}</td>` : ''}</tr>`).join('');
        return stateHeader + locations;
      }).join('');
  }).join('');

  const heading = imageViews
    ? '<thead><tr><th>Location</th><th>Viewers</th><th>Page loads</th><th>Images viewed</th></tr></thead>'
    : '<thead><tr><th>Location</th><th>Visitors</th><th>Page loads</th></tr></thead>';
  return `<section class="panel geography-panel"><h2>${escapeHtml(title)}</h2><p class="geo-mix-legend"><span class="geo-stars-new">&#9733; New</span> <span class="geo-stars-returning">&#9733; Returning</span> <span class="geo-stars-unknown">&#9733; Unknown</span> <span style="color:#76a9ff">$ Cart</span> <span style="color:#f0cf63">$ Checkout / payment</span> <span style="color:#66dc82">$ Order completed</span></p><table class="geo-table${imageViews ? ' geo-image-table' : ''}">${heading}<tbody>${body}</tbody></table><p class="geo-page-note">Open a page-load count for the visitor breakdown. Includes reloads; + means incomplete counts; &mdash; means unrecorded.${imageViews ? ' Counts cover sessions with an image view.' : ''}</p></section>`;
}

function renderImages(title, rows) {
  const orderedRows = rows?.length ? [...rows].sort((a, b) => {
    const aIsUs = a.dominantGeo && parseGeoLabel(a.dominantGeo).countryCode === 'US';
    const bIsUs = b.dominantGeo && parseGeoLabel(b.dominantGeo).countryCode === 'US';
    return Number(bIsUs) - Number(aIsUs);
  }) : [];
  const body = orderedRows.length ? orderedRows.map((row, index) => {
    const imageId = String(row.imageId || row.label || '');
    const pagePath = row.pagePath && String(row.pagePath).startsWith('/') ? String(row.pagePath) : `/art/${encodeURIComponent(imageId)}`;
    const href = `https://www.k4studios.com${pagePath}`;
    const thumb = `https://www.k4studios.com/img/${encodeURIComponent(imageId)}/s`;
    const priced = Number(row.pricingOpens || 0) > 0;
    const dominantGeo = row.dominantGeo ? parseGeoLabel(row.dominantGeo) : null;
    const stateAccent = dominantGeo?.countryCode === 'US';
    const geoStyle = stateAccent ? ` style="--image-geo-color:${stateColor(dominantGeo.region)}"` : '';
    const geoBar = stateAccent
      ? `<i class="image-geo-bar" title="${escapeHtml(`Top viewer city: ${dominantGeo.displayLabel}, ${dominantGeo.region} · ${formatNumber(row.dominantGeoViews)} ${Number(row.dominantGeoViews) === 1 ? 'view' : 'views'}`)}" aria-label="Dominant viewer location"></i>`
      : '';
    const geoLabel = dominantGeo
      ? `<small class="image-geo-label">Top area: ${escapeHtml(stateAccent ? dominantGeo.region : dominantGeo.countryName)} · ${formatNumber(row.dominantGeoViews)} ${Number(row.dominantGeoViews) === 1 ? 'view' : 'views'}</small>`
      : '';
    const imageLink = `<a class="image-row${priced ? ' pricing-opened' : ''}${stateAccent ? ' image-geo-us' : ''}"${geoStyle} href="${escapeHtml(href)}" target="_blank" rel="noopener">${geoBar}<img src="${escapeHtml(thumb)}" alt="" loading="${index < 4 ? 'eager' : 'lazy'}"><span><strong>${escapeHtml(imageId)}</strong><small title="${escapeHtml(pagePath)}">${escapeHtml(pagePath)}</small>${geoLabel}${priced ? `<em>Pricing: ${formatNumber(row.pricingOpens)}</em>` : ''}</span><b>${formatNumber(row.count)}</b></a>`;
    const shopping = renderGeoShopping({ ...row, displayLabel: imageId });
    return `<div class="image-shopping-row"><div class="image-shopping-slot"${shopping ? '' : ' aria-hidden="true"'}>${shopping}</div>${imageLink}</div>`;
  }).join('') : '<p class="empty">No image activity in this window.</p>';
  return `<section class="panel"><h2>${escapeHtml(title)}</h2><div class="image-list">${body}</div></section>`;
}

function renderCoreActions(groups, actions) {
  return `<section class="panel actions-panel"><h2>Core actions and groups</h2><div class="action-columns"><div><h3>Groups</h3>${renderRows(groups)}</div><div><h3>Actions</h3>${renderRows(actions)}</div></div></section>`;
}

function renderWallPreviews(rows = []) {
  const total = (rows || []).reduce((sum, row) => sum + Number(row.count || 0), 0);
  const body = (rows || []).map((row) => {
    const match = String(row.label).match(/^(.*) · ([ZPO])$/);
    const source = match?.[2];
    const sourceLabel = { Z: 'Zoom window', P: 'Pricing window', O: 'Order window' }[source] || 'Source not recorded';
    return `<tr><td>${escapeHtml(match?.[1] || row.label)}</td><td><span title="${sourceLabel}" aria-label="${sourceLabel}">${source || '—'}</span></td><td>${formatNumber(row.count)}</td><td>${total ? (100 * Number(row.count || 0) / total).toFixed(1) : '0.0'}%</td></tr>`;
  }).join('');
  return `<section class="panel wall-previews-panel"><h2>See on Wall</h2><p><strong>${formatNumber(total)}</strong> preview clicks</p><p class="fineprint">Clicks by print size and source in the selected reporting window. Z = Zoom · P = Pricing · O = Order · — = Source not recorded. Repeat clicks are included.</p>${body ? `<table><thead><tr><th>Print size</th><th>Source</th><th>Clicks</th><th>Share</th></tr></thead><tbody>${body}</tbody></table>` : '<p class="empty">No preview clicks recorded for this period.</p>'}</section>`;
}

function renderCartFunnel(rows) {
  return `<section class="panel cart-funnel"><h2>Shopping cart funnel</h2><p class="fineprint">Browser sessions reaching each step in this reporting window.</p>${renderRows(rows)}</section>`;
}

function renderHomepageWidgetClicks(counts) {
  return renderTable('Homepage widget clicks', [
    { label: 'Cowboy widget clicks', count: counts?.cowboy_widget_clicks || 0 },
    { label: 'Picture Show widget clicks', count: counts?.picture_shows_widget_clicks || 0 }
  ]);
}

function renderMerchantProductRows(rows) {
  if (!rows?.length) return '<p class="empty">No products recorded.</p>';
  return `<table><tbody>${rows.map((row) => {
    const path = String(row.label || '');
    const display = compactPathLabel(path, 54);
    const label = path.startsWith('/')
      ? `<a class="page-link" href="https://www.k4studios.com${escapeHtml(path)}" target="_blank" rel="noopener noreferrer">${escapeHtml(display)}</a>`
      : escapeHtml(display);
    return `<tr><td title="${escapeHtml(path)}">${label}</td><td>${formatNumber(row.count)}</td></tr>`;
  }).join('')}</tbody></table>`;
}

function renderMerchantInspections(data) {
  if (!Number(data?.sessions || 0)) return '';
  return `<details class="panel merchant-inspection"><summary><span>Google Merchant inspections</span><b class="merchant-inspection-badge" title="${formatNumber(data.sessions)} review ${Number(data.sessions) === 1 ? 'session' : 'sessions'}"><i aria-hidden="true">&#9733;</i>${formatNumber(data.sessions)}</b></summary><div class="merchant-inspection-body"><p class="sub">Google reviewed the live product and checkout experience. Preserved separately and excluded from shopper totals.</p><div class="merchant-inspection-grid"><div><h3>Review sessions</h3><strong class="merchant-inspection-count">${formatNumber(data.sessions)}</strong><h3>Observed location</h3>${renderRows(data.locations)}</div><div><h3>Checkout steps tested</h3>${renderRows(data.actions)}</div><div><h3>Products tested</h3>${renderMerchantProductRows(data.products)}</div></div></div></details>`;
}

function renderRows(rows) {
  if (!rows?.length) return '<p class="empty">No activity in this window.</p>';
  return `<table><tbody>${rows.map((row) => `<tr><td>${escapeHtml(row.label)}</td><td>${formatNumber(row.count)}</td></tr>`).join('')}</tbody></table>`;
}

export function renderV3Diagnostics(data) {
  return `<div class="diagnostic-grid">${renderTable('Non-core event mix', data?.eventMix)}${renderTable('Network mix', data?.asnMix)}${renderTable('User agents', data?.userAgents)}</div><p class="fineprint">Diagnostics were queried manually. Reloading the main report does not run these queries.</p>`;
}

export function renderDashboardV3({ summary }) {
  const window = summary?.window || { key: 'today', label: 'Today' };
  const state = summary?.state || {};
  const windows = [['today','Today'],['yesterday','Yesterday'],['7d','7 days'],['30d','30 days']]
    .map(([key,label]) => `<a class="${window.key === key ? 'active' : ''}" href="/__k4stats-v3?window=${key}">${label}</a>`).join('');
  const lastEvent = state.last_event_ts ? escapeHtml(state.last_event_ts) : 'not initialized';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>K4 Analytics V3</title><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Glegoo:wght@400;700&display=swap" rel="stylesheet"><style>
  :root{color-scheme:dark;--bg:#11130f;--panel:#1b1f18;--line:#343b2f;--gold:#d8b46a;--text:#f2f0e8;--muted:#a8ad9f;--entry-accent:#c996e8;--entry-zero:#b55f7d;--site-accent:#72bdd2;--new-accent:#72bdd2;--returning-accent:#75d876}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 'Glegoo',serif}main{max-width:1180px;margin:auto;padding:28px 18px 60px}header{display:flex;justify-content:space-between;gap:20px;align-items:end;flex-wrap:wrap}h1{margin:0;font:700 30px/1.25 'Glegoo',serif;color:var(--gold)}h2{font-size:17px;margin:0 0 12px}h3{font-size:13px;color:var(--muted);text-transform:uppercase}.sub,.fineprint{color:var(--muted)}nav,.update{display:flex;gap:7px;align-items:center;flex-wrap:wrap}nav a,button{border:1px solid var(--line);background:#24291f;color:var(--text);padding:8px 11px;border-radius:7px;text-decoration:none;cursor:pointer;font-family:inherit}nav a.active{border-color:var(--gold);color:var(--gold)}nav a.filter-toggle{margin-left:5px;border-color:#56705d}nav a.filter-active{border-color:#5fc47a;background:#193722;color:#a8edb9}button.primary{background:#735c2f;border-color:var(--gold)}button:disabled{opacity:.55;cursor:wait}.update{margin:18px 0}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px;margin:18px 0}.card,.panel,.system{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:15px}.card span{display:block;color:var(--muted);font-size:12px;text-transform:uppercase}.card strong{display:block;font-size:27px;margin-top:5px}.card.pricing-opened{border-color:#318a4b;background:#173621;box-shadow:inset 3px 0 #56c777}.card.pricing-opened span{color:#91e6a8}.card.visitor-mix-new{border-color:var(--new-accent);background:#182d32;box-shadow:inset 3px 0 var(--new-accent)}.card.visitor-mix-new span,.mix-new{color:var(--new-accent)!important}.card.visitor-mix-returning{border-color:var(--returning-accent);background:#193722;box-shadow:inset 3px 0 var(--returning-accent)}.card.visitor-mix-returning span,.mix-returning{color:var(--returning-accent)!important}.card.visitor-mix-even{border-color:var(--gold);background:#332c1d;box-shadow:inset 3px 0 var(--gold)}.card.visitor-mix-even span,.mix-even{color:var(--gold)!important}.grid,.diagnostic-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.visitor-mix-breakdown{grid-column:1/-1}.visitor-mix-totals{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:14px}.visitor-mix-totals>div{display:grid;grid-template-columns:1fr auto;align-items:end;padding:11px 13px;border:1px solid currentColor;border-radius:8px;background:#151912}.visitor-mix-totals span{grid-column:1/-1;font-size:11px;text-transform:uppercase}.visitor-mix-totals strong{font-size:25px}.visitor-mix-totals b{font-size:17px}.visitor-mix-breakdown th:not(:first-child),.visitor-mix-breakdown td:not(:first-child){text-align:right}.visitor-mix-breakdown .fineprint{margin:12px 0 0}.entry-site-stack{display:flex;flex-direction:column;gap:12px;min-width:0}.panel.accent-entry{border-color:color-mix(in srgb,var(--entry-accent) 55%,var(--line))}.panel.accent-site{border-color:color-mix(in srgb,var(--site-accent) 55%,var(--line))}.panel.accent-entry>h2,.panel.accent-site>h2{margin:-15px -15px 12px;padding:10px 14px;border-radius:9px 9px 0 0;border-bottom:1px solid currentColor}.panel.accent-entry>h2{color:var(--entry-accent);background:#2b2130}.panel.accent-site>h2{color:var(--site-accent);background:#182d32}.panel table{width:100%;border-collapse:collapse}.panel th{padding:4px 2px 7px;color:var(--muted);font-size:11px;font-weight:600;text-align:left;text-transform:uppercase}.panel td{padding:7px 2px;border-top:1px solid #292e25}.panel td:first-child{max-width:430px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.panel td:last-child{text-align:right;color:var(--gold);font-variant-numeric:tabular-nums}.entry-navigation table{table-layout:fixed}.entry-navigation .entries-col{width:52px}.entry-navigation .continued-col{width:72px}.entry-navigation .chapter-col{width:58px}.entry-navigation th:not(:first-child),.entry-navigation td:not(:first-child){text-align:right}.entry-navigation th{font-size:9px}.entry-navigation td:nth-child(n+2){color:var(--gold);font-variant-numeric:tabular-nums}.entry-navigation .entry-navigation-zero td,.entry-navigation .entry-navigation-zero .page-link{color:var(--entry-zero)}.oim-domain-funnel{grid-column:1/-1}.oim-domain-funnel>p{margin:-3px 0 11px;font-size:12px}.page-link{color:var(--text);text-decoration:none}.page-link:hover{color:var(--gold);text-decoration:underline}.device-section{grid-column:1/-1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:8px;border:2px solid #566149;border-radius:13px;background:#151912;box-shadow:0 0 0 1px #0c0e0b,inset 0 0 18px #0c0e0b}.device-panel{border-color:#414a39}.device-panel th:not(:first-child),.device-panel td:not(:first-child){text-align:right}.device-panel td:nth-child(2){color:var(--text);font-variant-numeric:tabular-nums}.device-icon{display:inline-block;width:34px;margin-right:8px;padding:2px 3px;border:1px solid currentColor;border-radius:4px;color:var(--device-color);background:color-mix(in srgb,var(--device-color) 12%,transparent);font:700 9px/1.2 system-ui;text-align:center}.device-windows{--device-color:#69a9ff}.device-mac{--device-color:#c7a6ff}.device-apple-mobile{--device-color:#ff91b8}.device-android{--device-color:#75d876}.device-other{--device-color:#d8b46a}.device-panel tr[class^="device-"] td:first-child{border-left:3px solid var(--device-color);padding-left:8px}.geo-table th:not(:first-child),.geo-table td:not(:first-child){text-align:right}.geo-table td:nth-child(2){color:var(--muted);font-variant-numeric:tabular-nums}.geo-table .geo-country th{padding:10px 3px 6px;border-top:2px solid var(--line);color:var(--gold);font-size:12px}.geo-table .geo-state th{padding:7px 3px 5px;border-top:1px solid color-mix(in srgb,var(--state-color) 50%,transparent);color:var(--state-color);font-size:11px}.geo-table .geo-us td:first-child{padding-left:11px;border-left:3px solid var(--state-color)}.geo-table .geo-us td{background:color-mix(in srgb,var(--state-color) 7%,transparent)}.geo-table .geo-international td{background:#181b16}.system{margin-top:14px}.system summary{cursor:pointer;font-weight:650}.system-controls{display:flex;gap:10px;align-items:center;margin:14px 0}.error{color:#ff9c91}.empty{color:var(--muted)!important;text-align:left!important}.image-row{display:grid;grid-template-columns:48px minmax(0,1fr) auto;gap:10px;align-items:center;padding:7px 5px;border-top:1px solid #292e25;color:var(--text);text-decoration:none}.image-row img{width:48px;height:48px;object-fit:cover;border-radius:5px;background:#0b0d0a}.image-row span,.image-row small{display:block;min-width:0}.image-row small{color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.image-row .image-geo-label{color:#c8cbbf;font-size:11px}.image-row b{color:var(--gold)}.image-row em{display:inline-block;margin-top:3px;color:#91e6a8;font-size:11px;font-style:normal;font-weight:700;text-transform:uppercase}.image-row.pricing-opened{margin:3px 0;border:1px solid #318a4b;border-radius:7px;background:#173621;box-shadow:inset 3px 0 #56c777}.image-row.pricing-opened img{outline:2px solid #56c777}.image-row.image-geo-us{position:relative;padding-left:14px}.image-geo-bar{position:absolute;inset:3px auto 3px 0;width:8px;border-radius:0 4px 4px 0;background:var(--image-geo-color);cursor:help}.action-columns{display:grid;grid-template-columns:1fr 2fr;gap:24px}.actions-panel{grid-column:1/-1}@media(max-width:720px){.grid,.diagnostic-grid,.action-columns,.device-section{grid-template-columns:1fr}}
  .geo-group-total{margin-left:5px;color:var(--muted);font-size:10px;font-weight:400;text-transform:none}
  .image-shopping-row{display:grid;grid-template-columns:22px minmax(0,1fr);align-items:center;gap:8px;min-width:0}.image-shopping-slot{width:22px;min-height:22px}.image-shopping-row>.image-row{min-width:0}
  .geo-mix-legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin:-4px 0 12px;font:11px/1.6 system-ui}.geo-stars-new{color:var(--new-accent)!important}.geo-stars-returning{color:var(--returning-accent)!important}.geo-stars-unknown{color:var(--muted)!important}.geo-table .geo-row td:first-child{overflow:visible;white-space:normal}.geo-location{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}.geo-location-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.geo-visitor-mix{display:inline-flex;align-items:center;gap:3px;flex:none}.geo-star-preview{display:inline-flex;align-items:center;font:14px/1.4 system-ui;letter-spacing:2px}.geo-overflow{position:relative;display:inline-block}.geo-overflow>summary{display:flex;align-items:center;justify-content:center;list-style:none;width:22px;height:22px;border:1px solid var(--line);border-radius:4px;background:#24291f;color:var(--text);cursor:pointer;font:16px/1 system-ui}.geo-overflow>summary::-webkit-details-marker{display:none}.geo-overflow>summary:focus-visible{outline:2px solid var(--site-accent);outline-offset:2px}.geo-overflow[open]>summary{border-color:var(--site-accent);color:var(--site-accent)}.geo-visitor-popover{position:absolute;z-index:20;right:0;top:100%;width:min(300px,calc(100vw - 55px));max-height:280px;overflow:auto;padding:12px;border:1px solid var(--site-accent);border-radius:7px;background:#151b18;box-shadow:0 8px 24px #0009;color:var(--text);font:12px/1.5 system-ui;text-align:left;white-space:normal}.geo-visitor-popover>strong{display:block;font-size:13px;overflow-wrap:anywhere}.geo-visitor-popover>p{margin:3px 0 9px;color:var(--muted)}.geo-visitor-group+.geo-visitor-group{margin-top:8px}.geo-full-stars{display:block;font:15px/1.6 system-ui;letter-spacing:3px;overflow-wrap:anywhere}
  .entry-label{display:flex;align-items:center;gap:6px;min-width:0}.entry-label .page-link{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.entry-expand{flex:none;width:22px;height:23px;padding:0;border-radius:4px;line-height:1;font:16px system-ui;color:var(--entry-accent)}.entry-grade{flex:none;display:inline-block;min-width:35px;font:700 11px/1.5 system-ui;text-align:right;font-variant-numeric:tabular-nums}.grade-unknown{color:var(--muted)!important}.grade-low{color:#d8a36b!important}.grade-medium{color:#e8d67b!important}.grade-high{color:#75d876!important}.entry-grade-legend{margin:12px 0 0;color:var(--muted);font:11px/1.6 system-ui}.entry-detail-row[hidden]{display:none}.entry-navigation .entry-detail-row>td{padding:5px 8px 10px;white-space:normal;text-align:left;color:var(--text);overflow:visible}.entry-visit{padding:9px 0;border-bottom:1px solid var(--line);font:12px/1.5 system-ui}.entry-visit-heading{display:flex;align-items:center;gap:9px;flex-wrap:wrap}.entry-visit-heading strong{font-weight:600}.entry-visit-heading>span:last-child{color:var(--muted)}.entry-visit-metrics{display:flex;flex-wrap:wrap;gap:3px 14px;margin-top:5px;color:var(--muted)}.entry-visit-metrics b{color:var(--text);font-weight:400}.entry-load-more{margin-top:9px;font-size:11px}.oim-domain-funnel{padding:0;align-self:start}.oim-domain-funnel>summary{padding:10px 14px;color:var(--entry-accent);background:#2b2130;border-radius:9px;cursor:pointer;font-size:17px;font-weight:700}.oim-domain-funnel[open]>summary{border-radius:9px 9px 0 0;border-bottom:1px solid var(--entry-accent)}.oim-empty{float:right;margin:4px 0 0 12px;color:var(--muted);font:11px/1.6 system-ui;font-weight:400}.oim-body{padding:12px 15px 15px}.oim-body>p{margin:0 0 11px;font-size:12px}
  .merchant-inspection{grid-column:1/-1;padding:0;border-color:#4285f4;background:#152238;box-shadow:inset 3px 0 #4285f4}.merchant-inspection>summary{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 15px;color:#8ab4f8;font-weight:700;cursor:pointer;list-style:none}.merchant-inspection>summary::-webkit-details-marker{display:none}.merchant-inspection>summary:before{content:'>';margin-right:-4px;color:#8ab4f8;transition:transform .15s ease}.merchant-inspection[open]>summary:before{transform:rotate(90deg)}.merchant-inspection>summary>span{flex:1}.merchant-inspection-badge{display:inline-flex;align-items:center;gap:5px;min-width:42px;justify-content:center;padding:3px 8px;border:1px solid #557bb3;border-radius:999px;background:#1d3150;color:#d8b46a;font-size:13px}.merchant-inspection-badge i{font-style:normal}.merchant-inspection-body{padding:0 15px 15px;border-top:1px solid #29456d}.merchant-inspection-body>p{margin:11px 0 13px}.merchant-inspection-grid{display:grid;grid-template-columns:.7fr 1fr 1.6fr;gap:22px}.merchant-inspection-count{display:block;margin:-4px 0 14px;color:#8ab4f8;font-size:28px}.merchant-inspection h3{margin:7px 0 5px}@media(max-width:720px){.merchant-inspection-grid{grid-template-columns:1fr}}
  .geo-table .geo-page-views{white-space:nowrap;vertical-align:top}.geo-page-depth>summary{color:var(--gold);text-decoration:underline dotted;text-underline-offset:4px;cursor:pointer}.geo-page-depth .geo-visitor-popover{text-align:left;white-space:normal}.geo-page-group{display:grid;grid-template-columns:1fr auto;gap:2px 10px;padding:7px 0;border-top:1px solid var(--line)}.geo-page-group small{grid-column:1/-1;color:var(--muted)}.geo-page-note{color:var(--muted);font-size:11px;margin:12px 0 0}.geo-table th:not(:first-child){max-width:70px}
  .geo-page-depth>summary{width:auto;min-width:28px;padding:2px 5px;font-size:14px}.geo-page-depth .geo-visitor-popover b{white-space:normal;text-align:right}.geo-page-depth .geo-visitor-popover small{white-space:normal}
  .geography-panel{min-width:0}.geo-table{table-layout:fixed}.geo-table th:not(:first-child){width:66px;max-width:none}.geo-image-table th:not(:first-child){width:55px}
  @media(max-width:720px){.grid{grid-template-columns:minmax(0,1fr)}.grid .panel{min-width:0}.grid .panel>table{table-layout:fixed}.grid .panel:not(.entry-navigation)>table:not(.geo-table) td:last-child{width:52px}}
  .entry-navigation .entry-navigation-measured td,.entry-navigation .entry-navigation-measured .page-link{color:#aab1b5}.entry-row-legend{font-size:11px;color:var(--muted);margin:0 0 10px}.entry-row-white{color:var(--text)}.entry-row-gray{color:#aab1b5}.entry-row-pink{color:var(--entry-zero)}
  .entry-site-stack{align-self:start}.entry-site-stack>.panel{flex:none;min-width:0}
  .retention-panel{border-color:#806044;background:#241e18}.retention-panel>summary{margin:-15px;padding:12px 15px;background:#60432d;color:#f2dfc6;border-radius:9px}.retention-panel[open]>summary{margin-bottom:12px;border-radius:9px 9px 0 0;border-bottom:1px solid #977149}.retention-panel progress{width:100%;height:12px;accent-color:#ad8051;background:#16120f;border:1px solid #806044;border-radius:6px;overflow:hidden}.retention-panel progress::-webkit-progress-bar{background:#16120f}.retention-panel progress::-webkit-progress-value{background:#ad8051}.retention-panel progress::-moz-progress-bar{background:#ad8051}
  .stats-bottom-row{grid-column:1/-1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start}.stats-bottom-row>.panel{min-width:0}.stats-bottom-row .actions-panel{grid-column:auto}.stats-bottom-row .action-columns{grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:16px}
  @media(max-width:720px){.stats-bottom-row,.stats-bottom-row .action-columns{grid-template-columns:minmax(0,1fr)}}
  </style></head><body><main><header><div><h1>K4 Analytics V3</h1><div class="sub">${escapeHtml(window.label)} · confirmed browser activity</div></div><nav>${windows}</nav></header>
  <div class="update"><button class="primary" id="update-stats" type="button">Update with new rows</button>${renderOpenOrdersButton()}${renderImageManagerControl()}<span id="update-status" class="sub">Current through ${lastEvent} · row ${formatNumber(state.last_raw_event_id)}</span></div>
  ${renderRetention(summary?.retention)}
  <div class="cards">${renderCards(summary?.counts || {}, window, summary?.visitorMix)}</div><div class="grid">${renderVisitorMixBreakdown(summary?.visitorMix, window)}${renderMerchantInspections(summary?.merchantInspections)}<div class="device-section">${renderDevices('Site visitor devices', summary?.siteDevices)}${renderDevices('Image viewer devices', summary?.imageDevices)}</div>${renderOimDomainFunnel(summary?.oimDomainFunnel)}${renderEntryNavigation(summary?.entryNavigation)}${renderTable('Top 25 site pages', summary?.topPages, { linkPaths: true, accent: 'site' })}
  <div class="entry-site-stack stats-left-column">${renderTable('Entry sources', summary?.acquisition)}${renderCollectionFilters(summary?.collectionFilters)}${summary?.checkoutIssues?.length ? renderTable('Checkout issues', summary.checkoutIssues) : ''}${renderTable('Expedition activity', summary?.expeditionActions)}${renderWallPreviews(summary?.wallPreviews)}</div>
  <div class="entry-site-stack stats-right-column">${renderHomepageWidgetClicks(summary?.counts)}${renderImages(`Images accessed ${window.label.toLowerCase()}`, summary?.topImages)}${renderCartFunnel(summary?.cartFunnel)}</div>
  ${renderGeography('Visitor geography', summary?.visitorGeography)}${renderGeography('Image viewer geography', summary?.imageGeography, { imageViews: true })}
  <div class="stats-bottom-row">${renderCoreActions(summary?.actionGroups, summary?.actions)}${renderArmaturePanel(summary?.armature)}</div></div>
  <details class="system"><summary>System & bot diagnostics</summary><p class="sub">This section makes no database queries until you request it.</p><div class="system-controls"><button id="load-diagnostics" type="button">Load diagnostics</button><span id="diagnostic-status" class="sub"></span></div><div id="diagnostics"></div></details>
  <p class="fineprint">The owner IP is excluded before persistence and from existing rollups. Opening V3 reads only compact summaries; it does not scan raw event history.</p>
  <script>
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function positionGeoPopover(detail){requestAnimationFrame(()=>{if(!detail.open)return;const p=detail.querySelector('.geo-visitor-popover');p.style.transform='';p.style.top='100%';p.style.bottom='auto';const box=p.getBoundingClientRect(),shift=box.left<12?12-box.left:box.right>innerWidth-12?innerWidth-12-box.right:0;p.style.transform='translateX('+shift+'px)';if(box.bottom>innerHeight-12&&detail.getBoundingClientRect().top>box.height+12){p.style.top='auto';p.style.bottom='100%';}});}
  document.querySelectorAll('.geo-overflow').forEach(detail=>{const fill=()=>detail.querySelectorAll('[data-star-count],[data-dollar-count]').forEach(group=>{if(!group.dataset.filled){group.textContent=(group.hasAttribute('data-dollar-count')?'$':'\u2605').repeat(Number(group.dataset.dollarCount || group.dataset.starCount)||0);group.dataset.filled='1';}});detail.addEventListener('toggle',()=>{if(detail.open){fill();positionGeoPopover(detail);}});detail.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse'){fill();detail.open=true;}});detail.addEventListener('pointerleave',()=>{if(!detail.contains(document.activeElement))detail.open=false;});detail.addEventListener('focusin',()=>{if(detail.querySelector('summary').matches(':focus-visible')){fill();detail.open=true;}});detail.addEventListener('focusout',event=>{if(!detail.contains(event.relatedTarget))detail.open=false;});detail.addEventListener('keydown',event=>{if(event.key==='Escape'){detail.querySelector('summary').focus();detail.open=false;}});});
  window.addEventListener('resize',()=>document.querySelectorAll('.geo-overflow[open]').forEach(positionGeoPopover));
  document.addEventListener('click',event=>document.querySelectorAll('.geo-overflow[open]').forEach(detail=>{if(!detail.contains(event.target))detail.open=false;}));
  async function loadEntryVisits(button,detail,append){const list=detail.querySelector('.entry-visit-list'),more=detail.querySelector('.entry-load-more');button.disabled=true;if(!append)list.textContent='Loading visits...';try{const params=new URLSearchParams({window:'${window.key}',path:detail.dataset.path});if(append&&detail.dataset.cursor)params.set('cursor',detail.dataset.cursor);const r=await fetch('/__k4stats-v3/entry-visits?'+params,{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw new Error(await r.text());const data=await r.json();if(append)list.insertAdjacentHTML('beforeend',data.html);else list.innerHTML=data.html;detail.dataset.loaded='1';detail.dataset.cursor=data.nextCursor||'';more.hidden=!data.nextCursor;}catch(e){if(!append)list.innerHTML='<p class="error">Could not load visits: '+esc(e.message||e)+'. Close and expand to retry.</p>';else{let error=detail.querySelector('.entry-load-error');if(!error){error=document.createElement('p');error.className='error entry-load-error';detail.appendChild(error);}error.textContent='Could not load more visits. Please retry.';}}finally{button.disabled=false;}}
  document.querySelectorAll('.entry-expand').forEach(button=>button.addEventListener('click',function(){const detail=document.getElementById(this.getAttribute('aria-controls')),open=this.getAttribute('aria-expanded')!=='true';this.setAttribute('aria-expanded',String(open));this.textContent=open?'-':'+';detail.hidden=!open;detail.dataset.path=this.dataset.entryPath;if(open&&detail.dataset.loaded!=='1')loadEntryVisits(this,detail,false);}));
  document.querySelectorAll('.entry-load-more').forEach(button=>button.addEventListener('click',function(){loadEntryVisits(this,this.closest('.entry-detail-row'),true);}));
  document.getElementById('update-stats').addEventListener('click',async function(){const b=this,s=document.getElementById('update-status');b.disabled=true;let total=0,d={hasMore:true};try{s.textContent='Catching up new rows…';const r=await fetch('/__k4stats-v3/update?maxRows=1000',{method:'POST',credentials:'same-origin',cache:'no-store'});if(!r.ok)throw new Error(await r.text());d=await r.json();total=Number(d.scanned||0);s.textContent='Current through '+(d.lastEventTs||'unknown')+' · '+total.toLocaleString()+' rows processed';if(d.hasMore){s.textContent+=' · more rows remain; click again to continue';b.disabled=false;}else{s.textContent+=' · caught up; reloading…';location.reload();}}catch(e){s.innerHTML='<span class="error">Update failed: '+esc(e.message||e)+'</span>';b.disabled=false;}});
  document.getElementById('load-diagnostics').addEventListener('click',async function(){const b=this,s=document.getElementById('diagnostic-status'),t=document.getElementById('diagnostics');b.disabled=true;s.textContent='Loading…';try{const r=await fetch('/__k4stats-v3/diagnostics?window=${encodeURIComponent(window.key)}',{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw new Error(await r.text());t.innerHTML=await r.text();s.textContent='Loaded just now';}catch(e){s.textContent='';t.innerHTML='<p class="error">Could not load diagnostics: '+esc(e.message||e)+'</p>';b.disabled=false;}});
  document.getElementById('run-retention')?.addEventListener('click',async function(){const b=this,s=document.getElementById('retention-result');b.disabled=true;s.textContent='Checking usage and archive…';try{const r=await fetch('/__k4stats-v3/retention',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:'{}'});const d=await r.json();s.textContent=d.status||'Check complete';if(d.ok&&d.deleted){location.reload();}}catch{s.textContent='Cleanup request stopped; refresh to check its saved status.';}finally{b.disabled=false;}});
  </script></main></body></html>`;
}
