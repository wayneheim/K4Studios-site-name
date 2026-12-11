import {COLLECTION_ACTION_LABELS} from '../../../../src/utils/collectionControlEvent.mjs';
export {COLLECTION_ACTION_LABELS};

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const number = value => Math.max(0, Math.floor(Number(value) || 0)).toLocaleString('en-US');

export function renderCollectionFilters({actions = [], themes = [], series = [], galleries = []} = {}) {
  const counts = new Map(actions.map(row => [row.label, Math.max(0, Number(row.count) || 0)]));
  const total = Object.values(COLLECTION_ACTION_LABELS).reduce((sum, label) => sum + (counts.get(label) || 0), 0);
  const rows = Object.values(COLLECTION_ACTION_LABELS).map(label => `<tr><td>${escapeHtml(label)}</td><td style="text-align:right">${number(counts.get(label))}</td></tr>`).join('');
  const detail = (title, entries) => entries.length ? `<details><summary>${escapeHtml(title)}</summary><table><tbody>${entries.map(row => `<tr><td style="overflow-wrap:anywhere">${escapeHtml(row.label)}</td><td style="text-align:right">${number(row.count)}</td></tr>`).join('')}</tbody></table></details>` : '';
  return `<section class="panel collection-filters" aria-labelledby="collection-filters-heading" style="border-color:#8274be"><h2 id="collection-filters-heading">Collection Filters</h2><p><strong style="font-size:27px">${number(total)}</strong> <span class="sub">uses</span></p><p class="sub">Committed actions on gallery /all pages. Repeat actions count as uses.</p>${total ? '' : '<p class="fineprint">No filter actions recorded for this period.</p>'}<table><thead><tr><th>Control</th><th style="text-align:right">Uses</th></tr></thead><tbody>${rows}</tbody></table>${detail('Themes selected', themes)}${detail('Series selected', series)}${detail('Galleries', galleries)}<p class="fineprint">Follows the selected date window and core traffic exclusions. Use Update with new rows to include newly recorded actions.</p></section>`;
}
