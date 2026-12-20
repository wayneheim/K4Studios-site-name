import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import {
  ARMATURE_PATH, ARMATURE_WILD_WEST_PATH, ARMATURE_MAGAZINE_URL, ARMATURE_ISSUE_URL,
  ARMATURE_AOTW_URL, describeArmatureClick, getArmatureDimensions,
} from '../../src/utils/armatureEvents.mjs';
import { buildV3RollupBatch, getV3ActionGroup } from '../src/analytics/v3/model.js';
import { updateV3Rollups } from '../src/analytics/v3/updater.js';
import { getV3CoreSummary } from '../src/analytics/v3/queries.js';
import { renderDashboardV3 } from '../src/analytics/v3/renderer.js';
import { renderArmaturePanel } from '../src/analytics/v3/armature-panel.js';

const origin = 'https://www.k4studios.com';
const click = options => describeArmatureClick({ origin, sourcePath: ARMATURE_PATH, ...options });
const pageClicks = [
  ...['/', ARMATURE_WILD_WEST_PATH].flatMap(sourcePath => [
    ...['image', 'cta'].map(widgetPart => ({ sourcePath, widgetPart, href: ARMATURE_PATH })),
    { sourcePath, widgetPart: 'aotw', href: ARMATURE_AOTW_URL },
  ]),
  ...['hero_article', 'hero_image', 'finale_cta', 'finale_cover'].map(placement => ({ placement, href: ARMATURE_MAGAZINE_URL })),
  { placement: 'hero_issue', href: ARMATURE_ISSUE_URL },
  { href: '/Other/Narrative-Vacuum' },
  { href: '/Other/Seeing?search=private-search#intro' },
  { href: `${ARMATURE_WILD_WEST_PATH}/Western-Narratives/Color/i-9BhX2Lj` },
];
const actions = pageClicks.map(options => ({ sourcePath: ARMATURE_PATH, ...options, ...click(options) }));
assert.equal(actions.length, 14);
assert.ok(actions.every(action => action.event));
assert.ok(actions.every(action => getV3ActionGroup(action.event) === 'Armature'));
assert.ok(actions.every(action => action.context.sourceLayer === action.context.trigger));
assert.equal(actions.find(action => action.href.includes('private-search')).context.galleryId, '/Other/Seeing');
for (const href of ['#inside-argument', '?view=test', ARMATURE_PATH + '/', 'mailto:test@example.com', 'javascript:alert(1)', 'https://example.com/']) {
  assert.equal(click({ href }), null, href);
}
assert.equal(click({ sourcePath: '/Other/Bio', href: ARMATURE_MAGAZINE_URL }), null);
assert.equal(click({ sourcePath: '/', widgetPart: 'image', href: '/Other/Bio' }), null);
assert.equal(click({ href: origin + '/Other/Bio' }).context.galleryId, '/Other/Bio');
assert.equal(click({ origin: 'http://localhost:8888', href: origin + '/Other/Bio' }).context.galleryId, '/Other/Bio');
assert.deepEqual(getArmatureDimensions({ event_type: 'armature_internal_click', page: ARMATURE_PATH, target_id: '//example.com/' }), []);

const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE raw_events (
  id INTEGER PRIMARY KEY,ts TEXT,event_type TEXT,target_id TEXT,page TEXT,session_id TEXT,visitor_id TEXT,
  referer TEXT,entry_referrer TEXT,document_referrer TEXT,previous_page TEXT,source TEXT,source_layer TEXT,country TEXT,
  region TEXT,city TEXT,cf_asn INTEGER,ua TEXT,ip TEXT,ip_hash TEXT,utm_source TEXT,utm_medium TEXT,
  utm_campaign TEXT,page_instance_id TEXT,engaged_ms INTEGER
); CREATE INDEX idx_raw_events_ts ON raw_events(ts);`);
const migrations = new URL('../migrations/', import.meta.url);
for (const name of (await readdir(migrations)).filter(name => name.includes('analytics-v3')
  || ['2026-11-13-add-visitor-status.sql', '2026-11-16-add-entry-engagement.sql'].includes(name)).sort()) {
  db.exec(await readFile(new URL(name, migrations), 'utf8'));
}
db.prepare('UPDATE analytics_v3_state SET last_raw_event_id=1 WHERE singleton=1').run();
const statements = [];
const env = { DB: {
  prepare(sql) {
    statements.push(sql);
    const bound = (values = []) => ({
      bind: (...next) => bound(next),
      async all() { return { results: db.prepare(sql).all(...values) }; },
      async first() { return db.prepare(sql).get(...values) || null; },
      async run() { return { meta: { changes: Number(db.prepare(sql).run(...values).changes) } }; },
    });
    return bound();
  },
  async batch(queries) { return Promise.all(queries.map(query => query.all())); },
} };
const now = new Date();
const base = { ts: now.toISOString(), source: 'js', session_id: 's-armature', visitor_id: 'v-armature',
  country: 'US', cf_asn: 10796, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', ip: '198.51.100.10' };
const valid = actions.map(action => ({ ...base, event_type: action.event, target_id: action.context.galleryId,
  source_layer: action.context.sourceLayer, page: action.sourcePath }));
valid.push({ ...base, event_type: 'page_view', target_id: ARMATURE_PATH, page: ARMATURE_PATH });
valid.push({ ...base, event_type: 'page_view', target_id: ARMATURE_PATH, page: ARMATURE_PATH + '/', session_id: 's-two', visitor_id: 'v-two' });
const repeatedMagazineClick = valid.find(row => row.event_type === 'armature_magazine_click');
valid.push({ ...repeatedMagazineClick });
const excluded = [
  { ...repeatedMagazineClick, ua: 'Googlebot' }, { ...repeatedMagazineClick, cf_asn: 16509 },
  { ...repeatedMagazineClick, source: 'edge' }, { ...repeatedMagazineClick, visitor_id: null },
  { ...repeatedMagazineClick, ip: '184.56.48.57' },
];
const yesterday = { ...valid[0], ts: new Date(now.getTime() - 86400000).toISOString() };
for (const [index, row] of [...valid, ...excluded, yesterday].entries()) {
  const event = { ...row, id: index + 2 }, keys = Object.keys(event);
  db.prepare(`INSERT INTO raw_events (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map(key => event[key]));
}
await updateV3Rollups(env, { maxRows: 3 });
await updateV3Rollups(env, { maxRows: 100 });
const snapshot = db.prepare('SELECT * FROM analytics_v3_daily_dimensions ORDER BY day,dimension,label').all();
await updateV3Rollups(env, { maxRows: 100 });
assert.deepEqual(db.prepare('SELECT * FROM analytics_v3_daily_dimensions ORDER BY day,dimension,label').all(), snapshot);
statements.length = 0;
const summary = await getV3CoreSummary(env, { now });
assert.deepEqual(Object.fromEntries(summary.armature.actions.map(row => [row.label, row.count])), {
  'Armature to Mountain Outlaw': 6, 'Widget to Armature page': 4, 'Armature to another K4 page': 3,
  'Article page views': 2, 'Widget to Art of the West': 2,
});
assert.equal(summary.armature.widgets.length, 6);
assert.equal(summary.armature.magazineLinks.length, 5);
assert.equal(summary.armature.destinations.length, 3);
assert.ok(!JSON.stringify(summary.armature).includes('private-search'));
assert.ok(!statements.some(sql => /\braw_events\b|\b(INSERT|UPDATE|DELETE)\b/i.test(sql)), 'Dashboard must only read summaries');
const week = await getV3CoreSummary(env, { now, windowKey: '7d' });
assert.equal(week.armature.actions.find(row => row.label === 'Widget to Armature page').count, 5);
const full = buildV3RollupBatch([...valid, ...excluded]);
assert.equal(full.dimensions.find(row => row.dimension === 'armature_action' && row.label === 'Armature to Mountain Outlaw').count, 6);
const html = renderDashboardV3({ summary });
assert.match(html, /class="panel armature-panel" id="armature"/);
assert.match(html, /Homepage: Image/);
assert.match(html, /Wild West: Explore button/);
assert.match(html, /Top article link/);
assert.match(html, /Closing bar/);
assert.match(html, /href="https:\/\/www.k4studios.com\/Other\/Seeing"/);
const escaped = renderArmaturePanel({ destinations: [{ label: '/<script>alert(1)</script>', count: 1 }, { label: '//evil.example', count: 1 }] });
assert.ok(!escaped.includes('<script>'));
assert.ok(!escaped.includes('href="https://www.k4studios.com//evil'));
assert.match(renderArmaturePanel(), /No clicks recorded/);
if (process.env.K4_ARMATURE_REVIEW_DIR) {
  fs.mkdirSync(process.env.K4_ARMATURE_REVIEW_DIR, { recursive: true });
  fs.writeFileSync(process.env.K4_ARMATURE_REVIEW_DIR + '/summary.json', JSON.stringify(summary, null, 2));
  const preview = html.replace('<body>', '<body><p style="padding:1rem;color:#fff;background:#765f45;text-align:center">LOCAL SAMPLE DATA - not live analytics</p>')
    .replace('id="armature"><h2>', 'id="armature"><p class="fineprint"><strong>LOCAL SAMPLE DATA - preview only</strong></p><h2>')
    .replace('id="update-stats"', 'id="update-stats" disabled');
  fs.writeFileSync(process.env.K4_ARMATURE_REVIEW_DIR + '/analytics.html', preview);
}
db.close();
console.log('Armature: link classification, incremental SQL rollups, exclusions, reporting windows, idempotency and dashboard rendering passed.');
