import { V3_DATACENTER_ASNS } from './model.js';
import { entryVisit, compareEntryNavigationRows } from './entry-engagement.js';
import { SHOPPING_STAGES } from './shopping.js';
import { getArmatureSummary } from '../../../../src/utils/armatureEvents.mjs';
import { summarizeGeoPageDepth } from './geo-page-depth.js';

const EASTERN_TIME_ZONE = 'America/New_York';
const diagnosticAsnList = V3_DATACENTER_ASNS.join(',');
const V3_OWNER_IP = '184.56.48.57';
const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: EASTERN_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
});
const dateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: EASTERN_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function easternDay(date) {
  const parts = Object.fromEntries(formatter.formatToParts(date)
    .filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function shiftDay(day, offset) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + offset)).toISOString().slice(0, 10);
}

export function easternDayStartSql(day) {
  const [year, month, date] = day.split('-').map(Number);
  const target = Date.UTC(year, month - 1, date);
  let candidate = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const actual = Object.fromEntries(dateTimeFormatter.formatToParts(new Date(candidate))
      .filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]));
    const actualValue = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
    candidate += target - actualValue;
  }
  return new Date(candidate).toISOString().replace('T', ' ').slice(0, 19);
}

export function getV3Window(windowKey = 'today', now = new Date()) {
  const today = easternDay(now);
  if (windowKey === 'yesterday') return { key: 'yesterday', label: 'Yesterday', startDay: shiftDay(today, -1), endDay: shiftDay(today, -1) };
  if (windowKey === '7d') return { key: '7d', label: 'Last 7 days', startDay: shiftDay(today, -6), endDay: today };
  if (windowKey === '30d') return { key: '30d', label: 'Last 30 days', startDay: shiftDay(today, -29), endDay: today };
  return { key: 'today', label: 'Today', startDay: today, endDay: today };
}

function rows(result) {
  return Array.isArray(result?.results) ? result.results : [];
}

export async function getV3CoreSummary(env, { windowKey = 'today', now = new Date() } = {}) {
  const window = getV3Window(windowKey, now);
  const bounds = [window.startDay, window.endDay];
  const [metricResult, peopleResult, dimensionResult, sessionBreakdownResult, oimDomainResult, deviceBreakdownResult, imageResult, visitorMixResult, stateResult] = await env.DB.batch([
    env.DB.prepare(`
      SELECT COALESCE(SUM(page_views),0) + (
          SELECT COUNT(*) FROM analytics_v3_daily_sessions
          WHERE day BETWEEN ? AND ? AND entry_is_image_fallback=1 AND page_view_count=0
        ) AS page_views,
        COALESCE(SUM(image_views),0) AS image_views,
        COALESCE(SUM(pricing_opens),0) AS pricing_opens,
        COALESCE(SUM(order_submits),0) AS order_submits,
        COALESCE(SUM(smugmug_clicks),0) AS smugmug_clicks,
        COALESCE(SUM(email_clicks),0) AS email_clicks
      FROM analytics_v3_daily_metrics WHERE day BETWEEN ? AND ?
    `).bind(...bounds, ...bounds),
    env.DB.prepare(`
      SELECT
        (SELECT COUNT(DISTINCT visitor_id) FROM analytics_v3_daily_visitors WHERE day BETWEEN ? AND ?) AS visitors,
        (SELECT COUNT(DISTINCT session_id) FROM analytics_v3_daily_sessions WHERE day BETWEEN ? AND ?) AS sessions,
        (SELECT COUNT(DISTINCT session_id) FROM analytics_v3_daily_sessions WHERE day BETWEEN ? AND ? AND engaged=1) AS engaged_sessions
    `).bind(...bounds, ...bounds, ...bounds),
    env.DB.prepare(`
      WITH compact AS (
        SELECT dimension,label,SUM(count) count
        FROM analytics_v3_daily_dimensions
        WHERE day BETWEEN ? AND ? AND dimension IN (
          'page','action','action_group','image_geo_views','expedition_action','wall_preview_size',
          'collection_action','collection_theme','collection_series','collection_gallery',
          'armature_action','armature_widget_link','armature_magazine_link','armature_internal_destination',
          'merchant_inspection_session','merchant_inspection_action',
          'merchant_inspection_product','merchant_inspection_location'
        )
        GROUP BY dimension,label
      ), fallback_pages AS (
        SELECT 'page' dimension,landing_page label,COUNT(*) count
        FROM analytics_v3_daily_sessions
        WHERE day BETWEEN ? AND ? AND entry_is_image_fallback=1 AND page_view_count=0 AND landing_page IS NOT NULL
        GROUP BY landing_page
      ), combined AS (
        SELECT * FROM compact UNION ALL SELECT * FROM fallback_pages
      )
      SELECT dimension,label,SUM(count) count FROM combined
      GROUP BY dimension,label ORDER BY dimension,count DESC
    `).bind(...bounds, ...bounds),
    env.DB.prepare(`
      WITH scoped AS MATERIALIZED (
        SELECT session_id,landing_page,entry_source,visitor_id,visitor_status,visitor_geo,image_geo,site_device,image_device,page_view_count,entry_evidence,shopping_activity
        FROM analytics_v3_daily_sessions WHERE day BETWEEN ? AND ?
      ), visitor_statuses AS MATERIALIZED (
        SELECT visitor_id,MAX(CASE WHEN visitor_status='new' THEN 1 ELSE 0 END) saw_new,
          MAX(CASE WHEN visitor_status='returning' THEN 1 ELSE 0 END) saw_returning
        FROM scoped WHERE visitor_id IS NOT NULL AND visitor_id<>'' GROUP BY visitor_id
      ), geo_members AS (
        SELECT 'visitor_geo' kind,COALESCE(visitor_geo,image_geo) label,visitor_id,shopping_activity,page_view_count,session_id
        FROM scoped WHERE COALESCE(visitor_geo,image_geo) IS NOT NULL AND visitor_id IS NOT NULL AND visitor_id<>''
        UNION ALL
        SELECT 'image_geo',image_geo,visitor_id,shopping_activity,page_view_count,session_id FROM scoped
        WHERE image_geo IS NOT NULL AND visitor_id IS NOT NULL AND visitor_id<>''
      ), geo_visitors AS (
        SELECT kind,label,visitor_id,
          SUM(COALESCE(page_view_count,0)) page_views,COUNT(DISTINCT session_id) sessions,
          COUNT(DISTINCT CASE WHEN COALESCE(page_view_count,0)=0 THEN session_id END) unrecorded_sessions,
          MAX(CASE WHEN ${SHOPPING_STAGES.map(({ event }) => `COALESCE(json_extract(shopping_activity,'$.${event}'),0)>0`).join(' OR ')} THEN 1 ELSE 0 END) shopping_activity,
          ${SHOPPING_STAGES.map(({ event }) => `SUM(COALESCE(json_extract(shopping_activity,'$.${event}'),0)) ${event}`).join(',')}
        FROM geo_members GROUP BY kind,label,visitor_id
      ), geo_mix AS (
        SELECT g.kind,g.label,COUNT(*) count,json_object(
          'newVisitors',SUM(v.saw_new),
          'returningVisitors',SUM(CASE WHEN v.saw_new=0 AND v.saw_returning=1 THEN 1 ELSE 0 END),
          'unknownVisitors',SUM(CASE WHEN v.saw_new=0 AND v.saw_returning=0 THEN 1 ELSE 0 END),
          'pageDepth',json_group_array(json_object(
            'status',CASE WHEN v.saw_new=1 THEN 'new' WHEN v.saw_returning=1 THEN 'returning' ELSE 'unknown' END,
            'pageViews',g.page_views,'sessions',g.sessions,'unrecordedSessions',g.unrecorded_sessions)),
          'shoppingVisitors',SUM(CASE WHEN g.shopping_activity>0 THEN 1 ELSE 0 END),
          'shoppingEvents',json_object(${SHOPPING_STAGES.map(({ event }) => `'${event}',SUM(g.${event})`).join(',')})
        ) visitor_mix FROM geo_visitors g JOIN visitor_statuses v USING(visitor_id)
        GROUP BY g.kind,g.label
      )
      SELECT 'entry_page' kind,landing_page label,COUNT(*) count,
        SUM(CASE WHEN page_view_count >= 2 THEN 1 ELSE 0 END) continued,
        SUM(CASE WHEN image_device IS NOT NULL OR image_geo IS NOT NULL THEN 1 ELSE 0 END) chapters,
        COUNT(json_extract(entry_evidence,'$.grade')) graded,
        COALESCE(SUM(json_extract(entry_evidence,'$.grade')),0) grade_total,NULL visitor_mix
        FROM scoped
        WHERE landing_page IS NOT NULL GROUP BY landing_page
      UNION ALL
      SELECT 'entry_source',entry_source,COUNT(*),NULL,NULL,NULL,NULL,NULL FROM scoped
        WHERE entry_source IS NOT NULL GROUP BY entry_source
      UNION ALL
      SELECT kind,label,count,NULL,NULL,NULL,NULL,visitor_mix FROM geo_mix
    `).bind(...bounds),
    env.DB.prepare(`
      SELECT oim_domain label,
        COUNT(*) entries,
        SUM(CASE WHEN page_view_count >= 2 THEN 1 ELSE 0 END) continued,
        SUM(CASE WHEN image_device IS NOT NULL OR image_geo IS NOT NULL THEN 1 ELSE 0 END) chapters
      FROM analytics_v3_daily_sessions
      WHERE day BETWEEN ? AND ? AND oim_domain IS NOT NULL
      GROUP BY oim_domain
      ORDER BY oim_domain
    `).bind(...bounds),
    env.DB.prepare(`
      SELECT 'site_device' kind,site_device label,COUNT(DISTINCT visitor_id) count
      FROM analytics_v3_daily_sessions
      WHERE day BETWEEN ? AND ? AND site_device IS NOT NULL GROUP BY site_device
      UNION ALL
      SELECT 'image_device',image_device,COUNT(DISTINCT visitor_id)
      FROM analytics_v3_daily_sessions
      WHERE day BETWEEN ? AND ? AND image_device IS NOT NULL GROUP BY image_device
    `).bind(...bounds, ...bounds),
    env.DB.prepare(`
      WITH grouped AS MATERIALIZED (
        SELECT image_id,MAX(NULLIF(page_path,'')) page_path,SUM(count) count,
          SUM(pricing_opens) pricing_opens,
          SUM(smugmug_clicks) smugmug_clicks,
          SUM(email_clicks) email_clicks,
          json_object(${SHOPPING_STAGES.map(({ event }) => `'${event}',SUM(COALESCE(json_extract(shopping_activity,'$.${event}'),0))`).join(',')}) shopping_events,
          SUM(${SHOPPING_STAGES.map(({ event }) => `COALESCE(json_extract(shopping_activity,'$.${event}'),0)`).join('+')}) shopping_total
        FROM analytics_v3_daily_images WHERE day BETWEEN ? AND ?
        GROUP BY image_id
      ), image_sessions AS MATERIALIZED (
        SELECT DISTINCT i.image_id,i.day,j.value session_id
        FROM analytics_v3_daily_images i,json_each(i.shopping_activity,'$._sessions') j
        WHERE i.day BETWEEN ? AND ?
      ), shopper_progress AS (
        SELECT i.image_id,json_object(${SHOPPING_STAGES.map(({ event }) => `'${event}',SUM(COALESCE(json_extract(s.shopping_activity,'$.${event}'),0))`).join(',')}) shopping_progress
        FROM image_sessions i JOIN analytics_v3_daily_sessions s ON s.day=i.day AND s.session_id=i.session_id
        GROUP BY i.image_id
      ), top_viewed AS (
        SELECT image_id FROM grouped WHERE count>0
        ORDER BY count DESC,image_id LIMIT 25
      ), image_geo_grouped AS MATERIALIZED (
        SELECT image_id,country,region,city,SUM(count) geo_views
        FROM analytics_v3_daily_image_geography WHERE day BETWEEN ? AND ?
        GROUP BY image_id,country,region,city
      ), image_geo_ranked AS (
        SELECT image_id,country,region,city,geo_views,
          ROW_NUMBER() OVER (PARTITION BY image_id ORDER BY geo_views DESC,country,region,city) geo_rank
        FROM image_geo_grouped
      )
      SELECT g.image_id,g.page_path,g.count,g.pricing_opens,g.smugmug_clicks,g.email_clicks,g.shopping_events,p.shopping_progress,
        x.country dominant_country,x.region dominant_region,x.city dominant_city,x.geo_views
      FROM grouped g LEFT JOIN image_geo_ranked x ON x.image_id=g.image_id AND x.geo_rank=1
      LEFT JOIN shopper_progress p ON p.image_id=g.image_id
      WHERE g.shopping_total>0 OR g.pricing_opens>0 OR g.smugmug_clicks>0 OR g.email_clicks>0 OR g.image_id IN (SELECT image_id FROM top_viewed)
      ORDER BY g.count DESC,g.pricing_opens DESC,(g.smugmug_clicks+g.email_clicks) DESC,g.image_id
    `).bind(...bounds, ...bounds, ...bounds),
    env.DB.prepare(`
      WITH per_day AS MATERIALIZED (
        SELECT day,visitor_id,
          MAX(CASE WHEN visitor_status='new' THEN 1 ELSE 0 END) saw_new,
          MAX(CASE WHEN visitor_status='returning' THEN 1 ELSE 0 END) saw_returning
        FROM analytics_v3_daily_sessions
        WHERE day BETWEEN ? AND ? AND visitor_id IS NOT NULL AND visitor_id<>''
        GROUP BY day,visitor_id
      ), period AS MATERIALIZED (
        SELECT visitor_id,MAX(saw_new) saw_new,MAX(saw_returning) saw_returning
        FROM per_day GROUP BY visitor_id
      ), combined AS (
        SELECT 'overall' scope,NULL day,
          SUM(CASE WHEN saw_new=1 THEN 1 ELSE 0 END) new_visitors,
          SUM(CASE WHEN saw_new=0 AND saw_returning=1 THEN 1 ELSE 0 END) returning_visitors,
          SUM(CASE WHEN saw_new=0 AND saw_returning=0 THEN 1 ELSE 0 END) unknown_visitors
        FROM period
        UNION ALL
        SELECT 'daily',day,
          SUM(CASE WHEN saw_new=1 THEN 1 ELSE 0 END),
          SUM(CASE WHEN saw_new=0 AND saw_returning=1 THEN 1 ELSE 0 END),
          SUM(CASE WHEN saw_new=0 AND saw_returning=0 THEN 1 ELSE 0 END)
        FROM per_day GROUP BY day
      )
      SELECT scope,day,new_visitors,returning_visitors,unknown_visitors
      FROM combined ORDER BY scope DESC,day DESC
    `).bind(...bounds),
    env.DB.prepare('SELECT last_raw_event_id, last_event_ts, updated_at FROM analytics_v3_state WHERE singleton=1')
  ]);

  const totals = rows(metricResult)[0] || {};
  const people = rows(peopleResult)[0] || {};
  const dimensionRows = rows(dimensionResult);
  const sessionRows = [...rows(sessionBreakdownResult), ...rows(deviceBreakdownResult)];
  const top = (dimension, limit) => dimensionRows.filter((row) => row.dimension === dimension)
    .slice(0, limit).map((row) => ({ label: row.label, count: Number(row.count || 0) }));
  const topSession = (kind, limit) => sessionRows.filter((row) => row.kind === kind)
    .map((row) => ({ label: row.label, count: Number(row.count || 0),
      ...(row.visitor_mix ? (() => {
        const { shoppingVisitors, shoppingEvents, pageDepth, ...visitorMix } = JSON.parse(row.visitor_mix);
        return { visitorMix, ...summarizeGeoPageDepth(pageDepth),
          ...(shoppingVisitors > 0 ? { shoppingVisitors, shoppingEvents } : {}) };
      })() : {}) }))
    .sort((a, b) => (b.count - a.count) || a.label.localeCompare(b.label)).slice(0, limit);
  const imageViewGeoCounts = new Map(top('image_geo_views', Number.MAX_SAFE_INTEGER)
    .map((row) => [row.label, row.count]));
  const cartFunnelLabels = ['Added to cart', 'Viewed cart', 'Started checkout', 'Calculated final total', 'Started payment', 'Order completed'];
  const actionCounts = new Map(top('action', Number.MAX_SAFE_INTEGER).map((row) => [row.label, row.count]));
  const visitorMixRows = rows(visitorMixResult);
  const normalizeMix = (row = {}) => ({
    newVisitors: Number(row.new_visitors || 0),
    returningVisitors: Number(row.returning_visitors || 0),
    unknownVisitors: Number(row.unknown_visitors || 0)
  });
  const overallVisitorMix = normalizeMix(visitorMixRows.find((row) => row.scope === 'overall'));
  const entryNavigation = sessionRows.filter((row) => row.kind === 'entry_page')
    .map((row) => ({
      label: row.label,
      entries: Number(row.count || 0),
      continued: Number(row.continued || 0),
      chapters: Number(row.chapters || 0),
      graded: Number(row.graded || 0),
      gradeTotal: Number(row.grade_total || 0)
    }))
    .sort(compareEntryNavigationRows)
    .slice(0, 25);
  return {
    window,
    state: rows(stateResult)[0] || null,
    counts: {
      visitors: Number(people.visitors || 0),
      sessions: Number(people.sessions || 0),
      engaged_sessions: Number(people.engaged_sessions || 0),
      page_views: Number(totals.page_views || 0), image_views: Number(totals.image_views || 0),
      pricing_opens: Number(totals.pricing_opens || 0), order_submits: Number(totals.order_submits || 0),
      smugmug_clicks: Number(totals.smugmug_clicks || 0), email_clicks: Number(totals.email_clicks || 0),
      cowboy_widget_clicks: actionCounts.get('Cowboy widget clicked') || 0,
      picture_shows_widget_clicks: actionCounts.get('Picture Shows widget clicked') || 0
    },
    topPages: top('page', 25),
    topImages: rows(imageResult).map((row) => ({
      label: row.image_id, imageId: row.image_id, pagePath: row.page_path || null,
      count: Number(row.count || 0), pricingOpens: Number(row.pricing_opens || 0),
      smugmugClicks: Number(row.smugmug_clicks || 0), emailClicks: Number(row.email_clicks || 0),
      shoppingEvents: row.shopping_events ? JSON.parse(row.shopping_events) : {},
      shoppingProgress: row.shopping_progress ? JSON.parse(row.shopping_progress) : {},
      dominantGeo: [row.dominant_city, row.dominant_region, row.dominant_country].filter(Boolean).join(', ') || null,
      dominantGeoViews: Number(row.geo_views || 0)
    })),
    entryPages: topSession('entry_page', 25),
    entryNavigation,
    oimDomainFunnel: rows(oimDomainResult).map((row) => ({
      label: row.label,
      entries: Number(row.entries || 0),
      continued: Number(row.continued || 0),
      chapters: Number(row.chapters || 0)
    })),
    acquisition: topSession('entry_source', 10),
    visitorGeography: topSession('visitor_geo', Number.MAX_SAFE_INTEGER),
    siteDevices: topSession('site_device', 5), imageDevices: topSession('image_device', 5),
    imageGeography: topSession('image_geo', Number.MAX_SAFE_INTEGER).map((row) => ({
      ...row, imageViews: imageViewGeoCounts.get(row.label) || 0
    })),
    armature: getArmatureSummary(top),
    wallPreviews: top('wall_preview_size', 32),
    collectionFilters: {
      actions: top('collection_action', 12), themes: top('collection_theme', 25),
      series: top('collection_series', 6), galleries: top('collection_gallery', 25),
    },
    expeditionActions: top('expedition_action', 30),
    actionGroups: top('action_group', 10),
    actions: top('action', 25).filter((row) => !['Order clicked — SmugMug', 'Order clicked — email'].includes(row.label)),
    cartFunnel: cartFunnelLabels.map((label) => ({ label, count: actionCounts.get(label) || 0 })),
    checkoutIssues: [...actionCounts].filter(([label]) => /^Checkout (error|canceled):/.test(label))
      .map(([label, count]) => ({ label, count })),
    visitorMix: {
      ...overallVisitorMix,
      daily: visitorMixRows.filter((row) => row.scope === 'daily').map((row) => ({
        day: row.day,
        ...normalizeMix(row)
      }))
    },
    merchantInspections: {
      sessions: top('merchant_inspection_session', Number.MAX_SAFE_INTEGER)
        .reduce((sum, row) => sum + row.count, 0),
      actions: top('merchant_inspection_action', 10),
      products: top('merchant_inspection_product', 20),
      locations: top('merchant_inspection_location', 10)
    }
  };
}

export async function getV3EntryVisits(env, { windowKey = 'today', now = new Date(), path, cursor = null } = {}) {
  const window = getV3Window(windowKey, now);
  const values = [window.startDay, window.endDay, path];
  if (cursor) values.push(cursor.day, cursor.sessionId);
  const result = await env.DB.prepare(`
    SELECT day,session_id,entry_evidence,entry_source,site_device,image_device,image_geo,page_view_count
    FROM analytics_v3_daily_sessions
    WHERE day BETWEEN ? AND ? AND landing_page=?
      ${cursor ? 'AND (day,session_id) < (?,?)' : ''}
    ORDER BY day DESC,session_id DESC LIMIT 101
  `).bind(...values).all();
  const found = rows(result);
  const page = found.slice(0, 100);
  const last = page.at(-1);
  return { visits: page.map(entryVisit), nextCursor: found.length > 100
    ? JSON.stringify({ day: last.day, sessionId: last.session_id }) : null };
}

export async function getV3Diagnostics(env, { windowKey = 'today', now = new Date() } = {}) {
  const window = getV3Window(windowKey, now);
  const start = easternDayStartSql(window.startDay);
  const end = easternDayStartSql(shiftDay(window.endDay, 1));
  const bounds = [start, end];
  const diagnosticPredicate = `(source<>'js' OR event_type IN ('direct_image','harvester_friction') OR cf_asn IN (${diagnosticAsnList}) OR country='T1' OR lower(COALESCE(ua,'')) LIKE '%bot%' OR lower(COALESCE(ua,'')) LIKE '%headless%')`;
  const ownerPredicate = `AND COALESCE(ip,ip_hash,'')<>'${V3_OWNER_IP}'`;
  const [eventMix, asnMix, userAgents] = await env.DB.batch([
    env.DB.prepare(`SELECT source || ' / ' || event_type AS label, COUNT(*) count FROM raw_events INDEXED BY idx_raw_events_ts WHERE ts>=? AND ts<? ${ownerPredicate} AND ${diagnosticPredicate} GROUP BY source,event_type ORDER BY count DESC LIMIT 30`).bind(...bounds),
    env.DB.prepare(`SELECT 'ASN ' || COALESCE(CAST(cf_asn AS TEXT),'unknown') label, COUNT(*) count FROM raw_events INDEXED BY idx_raw_events_ts WHERE ts>=? AND ts<? ${ownerPredicate} AND ${diagnosticPredicate} GROUP BY cf_asn ORDER BY count DESC LIMIT 20`).bind(...bounds),
    env.DB.prepare(`SELECT COALESCE(NULLIF(ua,''),'Unknown user agent') label, COUNT(*) count FROM raw_events INDEXED BY idx_raw_events_ts WHERE ts>=? AND ts<? ${ownerPredicate} AND ${diagnosticPredicate} GROUP BY ua ORDER BY count DESC LIMIT 15`).bind(...bounds)
  ]);
  const map = (result) => rows(result).map((row) => ({ label: row.label, count: Number(row.count || 0) }));
  return { window, eventMix: map(eventMix), asnMix: map(asnMix), userAgents: map(userAgents) };
}
