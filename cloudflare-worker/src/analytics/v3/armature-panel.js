import { ARMATURE_SUMMARY_LABELS } from '../../../../src/utils/armatureEvents.mjs';

const escape = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const count = value => Number(value || 0).toLocaleString('en-US');

function table(rows, linkPaths = false) {
  if (!rows?.length) return '<p class="empty">No clicks recorded in this window.</p>';
  return `<table><tbody>${rows.map(row => {
    const path = String(row.label || '');
    const label = linkPaths && path.startsWith('/') && !path.startsWith('//')
      ? `<a class="page-link" href="https://www.k4studios.com${escape(path)}" target="_blank" rel="noopener noreferrer">${escape(path)}</a>`
      : escape(path);
    return `<tr><td title="${escape(path)}">${label}</td><td>${count(row.count)}</td></tr>`;
  }).join('')}</tbody></table>`;
}

export function renderArmaturePanel(data = {}) {
  const counts = new Map((data.actions || []).map(row => [row.label, row.count]));
  return `<section class="panel armature-panel" id="armature"><h2>Armature</h2>
    <p class="fineprint">The Armature Beneath the Legends. Page views and clicks in the selected period. Repeat clicks count; historical clicks are unavailable.</p>
    ${table(ARMATURE_SUMMARY_LABELS.map(label => ({ label, count: counts.get(label) || 0 })))}
    <details><summary>See which links were clicked</summary>
      <h3>Widget links</h3>${table(data.widgets)}
      <h3>Mountain Outlaw links</h3>${table(data.magazineLinks)}
      <h3>Next K4 pages</h3>${table(data.destinations, true)}
    </details>
  </section>`;
}
