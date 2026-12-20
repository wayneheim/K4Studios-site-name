import assert from 'node:assert/strict';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { parse } from 'parse5';
import { getV3CoreSummary } from '../src/analytics/v3/queries.js';
import { summarizeV3Rollup } from '../src/analytics/v3/model.js';
import { renderDashboardV3 } from '../src/analytics/v3/renderer.js';

const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE raw_events (id INTEGER PRIMARY KEY);');
const migrations = new URL('../migrations/', import.meta.url);
for (const name of (await readdir(migrations)).filter((name) => name.includes('analytics-v3')
  || ['2026-11-13-add-visitor-status.sql', '2026-11-16-add-entry-engagement.sql'].includes(name)).sort()) {
  db.exec(await readFile(new URL(name, migrations), 'utf8'));
}
const now = new Date();
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
const past = new Date(`${day}T12:00:00Z`); past.setUTCDate(past.getUTCDate() - 2);
const previousDay = past.toISOString().slice(0, 10);
const city = 'Los Angeles, California, US', otherCity = 'Kent, Ohio, US';
const fixture = [
  [previousDay, 'a-new', 'a', 'new', city, null, 4],
  [day, 'a-return', 'a', 'returning', city, otherCity, 2],
  [day, 'b-1', 'b', 'returning', city, city, 1],
  [day, 'b-2', 'b', 'returning', city, city, 3],
  [day, 'c', 'c', null, city, null, 1],
  [day, 'd', 'd', 'new', city, city, 0],
  [day, 'e', 'e', 'returning', city, city, 1],
  [day, 'f', 'f', 'new', city, city, 1],
  [day, 'g', 'g', 'returning', city, city, 1],
  [day, 'h', 'h', null, null, city, 0]
];
for (const row of fixture) db.prepare(`INSERT INTO analytics_v3_daily_sessions
  (day,session_id,visitor_id,visitor_status,visitor_geo,image_geo,page_view_count) VALUES (?,?,?,?,?,?,?)`).run(...row);
const queries = [];
const env = { DB: {
  prepare(sql) {
    queries.push(sql);
    const bound = (values = []) => ({ bind: (...args) => bound(args), async all() { return { results: db.prepare(sql).all(...values) }; } });
    return bound();
  },
  async batch(statements) { return Promise.all(statements.map((statement) => statement.all())); }
} };
const summary = await getV3CoreSummary(env, { now, windowKey: '7d' });
const withoutDepth = items => items.map(({pageViews,unrecordedSessions,pageDepth,...row}) => row);
assert.deepEqual(withoutDepth(summary.visitorGeography), [{ label: city, count: 8,
  visitorMix: { newVisitors: 3, returningVisitors: 3, unknownVisitors: 2 } }]);
assert.deepEqual(withoutDepth(summary.imageGeography), [
  { label: city, count: 6, visitorMix: { newVisitors: 2, returningVisitors: 3, unknownVisitors: 1 }, imageViews: 0 },
  { label: otherCity, count: 1, visitorMix: { newVisitors: 1, returningVisitors: 0, unknownVisitors: 0 }, imageViews: 0 }
]);
assert.equal(queries.length, 9, 'Page depth must reuse the existing summary batch, not add requests');
assert.equal(summary.visitorGeography[0].pageViews, 14);
assert.equal(summary.visitorGeography[0].unrecordedSessions, 2, 'Missing measurements must not become one-page visitors');
assert.deepEqual(summary.visitorGeography[0].pageDepth.find(r=>r.status==='new'&&r.pageViews===6),
  {status:'new',pageViews:6,sessions:2,unrecordedSessions:0,visitors:1}, 'Merge one visitor across days and sessions');
assert.deepEqual(summary.visitorGeography[0].pageDepth.find(r=>r.status==='returning'&&r.pageViews===1),
  {status:'returning',pageViews:1,sessions:1,unrecordedSessions:0,visitors:2}, 'Group equal-depth visitors without losing each-visitor meaning');
assert.equal(summary.imageGeography.find(r=>r.label===city).pageViews,7);
assert.equal(summary.imageGeography.find(r=>r.label===otherCity).pageViews,2,
  'Image geography counts page loads only in sessions attributed to that image-viewer location');
assert.equal(summary.visitorGeography[0].count, Object.values(summary.visitorGeography[0].visitorMix).reduce((sum, value) => sum + value, 0));
assert.ok(queries.every((sql) => !/raw_events|\bINSERT\b|\bUPDATE\b/i.test(sql)), 'Geography mix reads compact summaries only');
const today = await getV3CoreSummary(env, { now, windowKey: 'today' });
assert.deepEqual(today.visitorGeography[0].visitorMix, { newVisitors: 2, returningVisitors: 4, unknownVisitors: 2 },
  'Classification follows the selected period, with new taking precedence only inside that period');
assert.equal(today.imageGeography.find((row) => row.label === otherCity).visitorMix.returningVisitors, 1);
assert.equal(today.visitorGeography[0].pageViews,10,'Exclude page loads outside the selected window');

const model = summarizeV3Rollup({ daily: [], dimensions: [], images: [], imageGeography: [], visitors: [],
  sessions: fixture.map(([day, sessionId, visitorId, visitorStatus, visitorGeo, imageGeo, pageViewCount]) => ({ day, sessionId, visitorId, visitorStatus, visitorGeo, imageGeo, pageViewCount })) });
assert.deepEqual(model.visitorGeography, summary.visitorGeography, 'Archive and SQL models must use identical distinct-visitor classification');
assert.deepEqual(model.imageGeography, summary.imageGeography);

const html = renderDashboardV3({ summary });
const tree = parse(html);
const nodes = [];
function walk(node) { nodes.push(node); for (const child of node.childNodes || []) walk(child); }
walk(tree);
const attr = (node, name) => node.attrs?.find((attribute) => attribute.name === name)?.value;
const hasClass = (node, name) => (attr(node, 'class') || '').split(' ').includes(name);
const text = node => node.nodeName === '#text' ? node.value : (node.childNodes || []).map(text).join('');
const previews = nodes.filter((node) => hasClass(node, 'geo-star-preview'));
assert.deepEqual(previews.map((node) => (text(node).match(/★/g) || []).length), [5, 5, 1], 'At most five visitor stars belong in each row');
assert.ok(previews.some((node) => attr(node, 'aria-label') === '3 new, 3 returning, 2 unknown; 8 distinct visitors'));
assert.equal(nodes.filter((node) => hasClass(node, 'geo-overflow')&&!hasClass(node,'geo-page-depth')).length, 2, 'Only counts above five get +');
assert.equal(nodes.filter(node=>hasClass(node,'geo-page-depth')).length,3,'Each geography row has its own visitor page breakdown');
assert.ok(html.includes('Page loads include reloads, not distinct pages.'));
assert.ok(html.includes('1 page load each'));
assert.ok(html.includes('Page loads unrecorded'));
assert.ok(html.includes('14+'));
assert.ok(!html.includes('visitor_id'),'Anonymous page-depth groups must not expose visitor IDs');
assert.ok(renderDashboardV3({summary:{}}).includes('colspan="4"'),'Empty image geography needs four columns');
assert.ok(nodes.filter((node) => hasClass(node, 'geo-overflow')).every((node) => attr(node, 'open') === undefined));
assert.ok(nodes.some((node) => hasClass(node, 'geo-full-stars') && attr(node, 'data-star-count') === '3'));
assert.ok(!/<span class="geo-full-stars[^>]*>★/.test(html), 'Full lists materialize on demand without adding database reads');
const legacy = renderDashboardV3({ summary: { visitorGeography: [{ label: 'Unclassified, GB', count: 1 }] } });
assert.ok(legacy.includes('0 new, 0 returning, 1 unknown; 1 distinct visitors'));
assert.ok(html.includes('var(--new-accent)') && html.includes('var(--returning-accent)'));
await mkdir(new URL('../tmp/', import.meta.url), { recursive: true });
await writeFile(new URL('../tmp/geo-mix-preview.html', import.meta.url), html);
console.log('Geography visitor mix passed: distinct visitors, period precedence, image fallback, unknowns, five-star limit, full-list counts, summary-only SQL.');

// Shopping badges deduplicate repeated sessions and honor geography/window bounds.
db.prepare("UPDATE analytics_v3_daily_sessions SET shopping_activity=? WHERE session_id IN ('b-1','b-2','a-new')").run(JSON.stringify({native_cart_view:1,native_checkout_quote:1}));
const shopping = await getV3CoreSummary(env, { now, windowKey: '7d' });
assert.equal(shopping.visitorGeography[0].shoppingVisitors, 2);
assert.equal(shopping.imageGeography.find(r => r.label === city).shoppingVisitors, 1);
assert.equal(shopping.imageGeography.find(r => r.label === otherCity).shoppingVisitors, undefined);
const shoppingToday = await getV3CoreSummary(env, { now });
assert.equal(shoppingToday.visitorGeography[0].shoppingVisitors, 1);
assert.equal(shoppingToday.visitorGeography[0].count, today.visitorGeography[0].count);
const shoppingHtml = renderDashboardV3({ summary: shopping });
assert.equal((shoppingHtml.match(/class="geo-overflow geo-shopping"/g) || []).length, 2);
assert.ok(shoppingHtml.includes('Cart activity alone is not a completed order.'));
assert.ok(queries.every(sql => !/raw_events|\bINSERT\b|\bUPDATE\b/i.test(sql)));
console.log('Shopping geography passed: distinct shoppers, repeated sessions, window bounds, both badges, unchanged visitor counts, summary-only reads.');

const fiveEvents = { native_cart_view: 2, native_checkout_start: 1, native_checkout_quote: 1, native_order_complete: 1 };
const paidHtml = renderDashboardV3({ summary: { visitorGeography: [{ label: city, count: 2, shoppingVisitors: 2, shoppingEvents: fiveEvents }] } });
assert.equal((paidHtml.match(/class="geo-overflow geo-shopping"/g) || []).length, 1, 'Only one dollar marker per city');
assert.ok(paidHtml.includes('<summary style="color:#66dc82;'), 'Completed order makes the marker green');
assert.ok(paidHtml.includes('5 recorded funnel events'));
const quotedHtml = renderDashboardV3({ summary: { visitorGeography: [{ label: city, count: 1, shoppingVisitors: 1, shoppingEvents: {native_checkout_quote: 1} }] } });
assert.ok(quotedHtml.includes('<summary style="color:#f0cf63;'), 'A quote is yellow, not a successful order');
const errorHtml = renderDashboardV3({ summary: { visitorGeography: [{ label: city, count: 1, shoppingVisitors: 1, shoppingEvents: {native_checkout_error: 1} }] } });
assert.ok(errorHtml.includes('<summary style="color:#f08080;'), 'Checkout failures are red');
const script = paidHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(script);
const setupLine = script.split('\n').find(line => line.includes("document.querySelectorAll('.geo-overflow').forEach"));
const groups = [2,1,1,1].map(count => ({dataset:{dollarCount:String(count)},hasAttribute:name=>name==='data-dollar-count'}));
const handlers={};const detail={querySelectorAll:()=>groups,addEventListener:(name,handler)=>handlers[name]=handler};
vm.runInNewContext(setupLine,{document:{querySelectorAll:()=>[detail]},positionGeoPopover:()=>{}});
handlers.pointerenter({pointerType:'mouse'});
assert.deepEqual(groups.map(group=>group.textContent), ['$$','$','$','$']);
assert.equal(detail.open,true);
console.log('Shopping colors and popup passed: one marker, five lazily rendered dollars, quote yellow, completion green, failure red, valid interactive script.');

for(const [sampleDay,pages] of [[previousDay,2],[day,3]])db.prepare(`INSERT INTO analytics_v3_daily_sessions
  (day,session_id,visitor_id,visitor_status,visitor_geo,image_geo,page_view_count) VALUES (?,?,?,?,?,?,?)`)
  .run(sampleDay,'midnight-session','midnight-visitor','returning','Crossover, Texas, US','Crossover, Texas, US',pages);
const acrossMidnight=await getV3CoreSummary(env,{now,windowKey:'7d'});
assert.deepEqual(acrossMidnight.visitorGeography.find(r=>r.label==='Crossover, Texas, US').pageDepth,
  [{status:'returning',pageViews:5,sessions:1,unrecordedSessions:0,visitors:1}], 'An overnight session is one session across daily rows');
db.prepare("DELETE FROM analytics_v3_daily_sessions WHERE visitor_id='midnight-visitor'").run();

for(let index=0;index<21;index++)db.prepare(`INSERT INTO analytics_v3_daily_sessions
  (day,session_id,visitor_id,visitor_status,visitor_geo,image_geo,page_view_count) VALUES (?,?,?,?,?,?,?)`)
  .run(day,`extra-session-${index}`,`extra-visitor-${index}`,'new',`Location ${index}, NSW, AU`,`Location ${index}, NSW, AU`,1);
const queryCount=queries.length;
const allLocations=await getV3CoreSummary(env,{now,windowKey:'7d'});
assert.equal(allLocations.visitorGeography.length,22,'Do not silently drop visitor locations after the first twenty');
assert.equal(allLocations.imageGeography.length,23,'Keep the complete image-viewer geography too');
assert.equal(allLocations.visitorGeography.reduce((sum,r)=>sum+r.pageViews,0),35);
assert.equal(queries.length-queryCount,9);
assert.ok(queries.every(sql=>!/\braw_events\b|\bINSERT\b|\bUPDATE\b|\bDELETE\b/i.test(sql)));
console.log('Geography page depth passed: same nine read-only queries, per-visitor grouping, repeated sessions, cohort/window scope, unrecorded counts and all locations.');
