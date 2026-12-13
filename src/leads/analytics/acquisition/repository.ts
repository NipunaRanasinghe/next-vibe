import "server-only";

/**
 * Acquisition report: where visitors and leads come from, humans vs bots.
 *
 * Every metric counts events inside the window (leads created, visits,
 * signups, first chats, first payments) for leads matching the segment.
 */
import { type SQL, sql } from "drizzle-orm";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { databaseFailureDiagnostics } from "next-vibe/database/error-diagnostics";
import { readSenseMetric } from "next-vibe/dataflow/views/query/metric";
import {
  senseBucketInterval,
  senseQueryFromAnalyticsWindow,
} from "next-vibe/dataflow/views/query/window";
import { senseTableCsv } from "next-vibe/dataflow/views/table/csv";
import {
  normalizeSenseTableQuery,
  SENSE_TABLE_PAGE_SIZE,
  type SenseTableQuery,
  type SenseTableResult,
  type SenseTableRow,
} from "next-vibe/dataflow/views/table/schema";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { UserRole } from "next-vibe/identity/roles/enum";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { Platform } from "next-vibe/platforms/platforms";
import type {
  BreakdownRow,
  Kpi,
  TimeSeries,
} from "next-vibe/unified-ui/analytics/schema";
import type { AnalyticsWindow } from "next-vibe/unified-ui/analytics/window";
import {
  fillBuckets,
  serializeWindow,
  toDayKey,
  utcDay,
} from "next-vibe/unified-ui/analytics/window";
import {
  bucketSql,
  inPreviousWindowSql,
  inWindowSql,
  utcSql,
} from "next-vibe/unified-ui/analytics/window-sql";
import type { QueryResultRow } from "pg";

import { usdSql } from "@/payment/analytics/money-sql";
import { PaymentStatus } from "@/payment/enum";

import { isBotFamilySql, notBotFamilySql } from "../bot-sql";
import {
  BotFamily,
  isBotFamily,
  LeadChannelFilter,
  LeadDeviceFilter,
  LeadDimension,
  NONE_FILTER_VALUE,
  TrafficFilter,
} from "../enum";
import type { LeadSegmentFilters } from "../filters";
import {
  hasSegmentFilters,
  LEAD_SEGMENT_TEXT_KEYS,
  pickSegmentFilters,
} from "../filters";
import {
  andAll,
  dimensionColumn,
  leadFactsSql,
  segmentConditions,
} from "../segment-sql";
import { leadDataFloor, relevantLeadsCondition } from "../window-sql";
import {
  resolveCompleteLeadWindow,
  type SourceComparisonRow,
} from "./analysis";
import type {
  AcquisitionReportRequestOutput,
  AcquisitionReportResponseOutput,
} from "./definition";
import definition from "./definition";
import type { AcquisitionReportT } from "./i18n";
import { acquisitionMetrics, acquisitionSourceDescriptor } from "./metrics";

type LeadDimensionValue = (typeof LeadDimension)[keyof typeof LeadDimension];

export interface AcquisitionKpis {
  visits: Kpi;
  humanVisits: Kpi;
  botVisits: Kpi;
  /** Visits of leads without a recorded user agent (neither human nor bot). */
  unknownVisits: Kpi;
  visitors: Kpi;
  humanLeads: Kpi;
  botLeads: Kpi;
  unknownLeads: Kpi;
  signups: Kpi;
  firstChats: Kpi;
  payers: Kpi;
}

export interface AcquisitionCore {
  kpis: AcquisitionKpis;
  trend: TimeSeries;
}

interface AcquisitionTotals {
  humanLeads: number;
  botLeads: number;
  unknownLeads: number;
  signups: number;
  firstChats: number;
  payers: number;
  prevHumanLeads: number;
  prevBotLeads: number;
  prevUnknownLeads: number;
  prevSignups: number;
  prevFirstChats: number;
  prevPayers: number;
  visits: number;
  visitors: number;
  prevVisits: number;
  prevVisitors: number;
  humanVisits: number;
  prevHumanVisits: number;
  botVisits: number;
  prevBotVisits: number;
  unknownVisits: number;
  prevUnknownVisits: number;
}

/** `WITH seg AS (...)`: lead facts restricted to the win and the segment. */
function segmentCte(
  win: AnalyticsWindow,
  filters: LeadSegmentFilters,
  columns: SQL,
): SQL {
  return sql`seg AS (
    SELECT ${columns} FROM (${leadFactsSql(relevantLeadsCondition(win))}) f
    WHERE ${andAll(segmentConditions(filters))}
  ),
  seg_users AS (
    SELECT user_id, min(signed_up_at) AS signed_up_at, min(first_paid_at) AS first_paid_at
    FROM seg WHERE user_id IS NOT NULL GROUP BY user_id
  )`;
}

const HUMAN = BotFamily.HUMAN;
/** One person: the account when the lead has one, else the lead. */
const PERSON = sql`coalesce(user_id::text, id::text)`;
const NO_UA = BotFamily.NO_UA;
/** Known bot (unknown / no user agent is neither human nor bot). */
const isBot = (family: SQL): SQL => isBotFamilySql(family);

/**
 * Filter condition on `crawler_visits` (`cv` alias) matching `filters`.
 * Returns `sql\`FALSE\`` when filters exclude leadless crawler visits (e.g.
 * humans-only, non-bot device, channel/attribution/geo text filters).
 */
function crawlerVisitsCondition(filters: LeadSegmentFilters): SQL {
  const picked = pickSegmentFilters(filters);
  if (
    picked.traffic === TrafficFilter.HUMANS ||
    picked.traffic === TrafficFilter.UNKNOWN ||
    picked.traffic === TrafficFilter.NOT_BOTS
  ) {
    return sql`FALSE`;
  }
  if (picked.botFamily && !isBotFamily(picked.botFamily)) {
    return sql`FALSE`;
  }
  if (picked.device && picked.device !== LeadDeviceFilter.BOT) {
    return sql`FALSE`;
  }
  if (picked.channelType) {
    return sql`FALSE`;
  }
  if (LEAD_SEGMENT_TEXT_KEYS.some((key) => picked[key] !== undefined)) {
    return sql`FALSE`;
  }
  return picked.botFamily
    ? sql`cv.bot_family = ${picked.botFamily}`
    : isBot(sql`cv.bot_family`);
}

function kpi(value: number, previous: number, win: AnalyticsWindow): Kpi {
  return { value, previous: win.previousFrom ? previous : null };
}

/**
 * Accounts with no lead at all (no journey, no converted lead): the lead facts
 * cannot see them, so unfiltered signup counts add them as UNATTRIBUTED.
 */
function includesUnattributedAccounts(filters: LeadSegmentFilters): boolean {
  return Object.entries(pickSegmentFilters(filters)).every(
    ([key, value]) =>
      (key === "channelType" && value === LeadChannelFilter.UNATTRIBUTED) ||
      (key === "channel" && value === NONE_FILTER_VALUE),
  );
}

function unattributedAccounts(win: AnalyticsWindow): SQL {
  return sql`users u WHERE NOT EXISTS (
    SELECT 1 FROM growth_journeys j
    JOIN leads l ON l.id = j.lead_id
    WHERE j.user_id = u.id AND l.created_at < ${utcSql(win.to)}
  ) AND NOT EXISTS (
    SELECT 1 FROM leads l
    LEFT JOIN growth_journeys j ON j.lead_id = l.id
    WHERE l.converted_user_id = u.id AND j.user_id IS NULL
      AND l.created_at < ${utcSql(win.to)}
  )`;
}

async function unlinkedSignups(win: AnalyticsWindow): Promise<{
  current: number;
  previous: number;
  buckets: { bucket: string; value: number }[];
}> {
  const w = inWindowSql(sql`u.created_at`, win);
  const p = inPreviousWindowSql(sql`u.created_at`, win);
  const [totals, buckets] = await Promise.all([
    db.execute<QueryResultRow & { current: number; previous: number }>(sql`
      SELECT count(*) FILTER (WHERE ${w})::int AS current,
        count(*) FILTER (WHERE ${p})::int AS previous
      FROM ${unattributedAccounts(win)} AND (${w} OR ${p})
    `),
    db.execute<QueryResultRow & { bucket: string; value: number }>(sql`
      SELECT ${bucketSql(sql`u.created_at`, win.bucket)} AS bucket, count(*)::int AS value
      FROM ${unattributedAccounts(win)} AND ${w} GROUP BY 1
    `),
  ]);
  return {
    current: totals.rows[0]?.current ?? 0,
    previous: totals.rows[0]?.previous ?? 0,
    buckets: buckets.rows,
  };
}

export async function computeAcquisitionCore(
  win: AnalyticsWindow,
  filters: LeadSegmentFilters,
): Promise<AcquisitionCore> {
  const w = (column: SQL): SQL => inWindowSql(column, win);
  const p = (column: SQL): SQL => inPreviousWindowSql(column, win);
  const created = sql`created_at`;
  const signed = sql`signed_up_at`;
  const chat = sql`first_chat_at`;
  const paid = sql`first_paid_at`;
  const visited = sql`v.visited_at`;
  const crawlerFilter = crawlerVisitsCondition(filters);
  const crawlerBucket = sql`cv.bucket_hour`;
  // Totals and time buckets share the same filtered lead facts and snapshot.
  // Carry only the fields both aggregates need.
  const segment = segmentCte(
    win,
    filters,
    sql`f.id, f.user_id, f.created_at, f.signed_up_at, f.first_chat_at, f.first_paid_at, f.bot_family`,
  );

  const bucket = win.bucket;
  const {
    rows: [{ totals, series }],
  } = await db.execute<
    QueryResultRow & {
      totals: AcquisitionTotals;
      series: { key: string; bucket: string; value: number }[];
    }
  >(sql`
    WITH ${segment},
    visit_totals AS (
      SELECT
        count(*) FILTER (WHERE ${w(visited)})::int AS visits,
        count(DISTINCT v.lead_id) FILTER (WHERE ${w(visited)})::int AS visitors,
        count(*) FILTER (WHERE ${p(visited)})::int AS "prevVisits",
        count(DISTINCT v.lead_id) FILTER (WHERE ${p(visited)})::int AS "prevVisitors",
        count(*) FILTER (WHERE ${w(visited)} AND seg.bot_family = ${HUMAN})::int AS "humanVisits",
        count(*) FILTER (WHERE ${p(visited)} AND seg.bot_family = ${HUMAN})::int AS "prevHumanVisits",
        count(*) FILTER (WHERE ${w(visited)} AND ${isBot(sql`seg.bot_family`)})::int AS "botVisits",
        count(*) FILTER (WHERE ${p(visited)} AND ${isBot(sql`seg.bot_family`)})::int AS "prevBotVisits",
        count(*) FILTER (WHERE ${w(visited)} AND seg.bot_family = ${NO_UA})::int AS "unknownVisits",
        count(*) FILTER (WHERE ${p(visited)} AND seg.bot_family = ${NO_UA})::int AS "prevUnknownVisits"
      FROM growth_visits v JOIN seg ON seg.id = v.lead_id
      WHERE ${w(visited)} OR ${p(visited)}
    ),
    crawler_visit_totals AS (
      SELECT
        coalesce(sum(cv.visit_count) FILTER (WHERE ${w(crawlerBucket)}), 0)::int AS visits,
        coalesce(sum(cv.visit_count) FILTER (WHERE ${p(crawlerBucket)}), 0)::int AS "prevVisits"
      FROM crawler_visits cv
      WHERE (${crawlerFilter}) AND (${w(crawlerBucket)} OR ${p(crawlerBucket)})
    ),
    totals AS (
      SELECT
        count(*) FILTER (WHERE ${w(created)} AND bot_family = ${HUMAN})::int AS "humanLeads",
        count(*) FILTER (WHERE ${w(created)} AND ${isBot(sql`bot_family`)})::int AS "botLeads",
        count(*) FILTER (WHERE ${w(created)} AND bot_family = ${NO_UA})::int AS "unknownLeads",
        (SELECT count(*)::int FROM seg_users WHERE ${w(signed)}) AS signups,
        count(DISTINCT ${PERSON}) FILTER (WHERE ${w(chat)})::int AS "firstChats",
        (SELECT count(*)::int FROM seg_users WHERE ${w(paid)}) AS payers,
        count(*) FILTER (WHERE ${p(created)} AND bot_family = ${HUMAN})::int AS "prevHumanLeads",
        count(*) FILTER (WHERE ${p(created)} AND ${isBot(sql`bot_family`)})::int AS "prevBotLeads",
        count(*) FILTER (WHERE ${p(created)} AND bot_family = ${NO_UA})::int AS "prevUnknownLeads",
        (SELECT count(*)::int FROM seg_users WHERE ${p(signed)}) AS "prevSignups",
        count(DISTINCT ${PERSON}) FILTER (WHERE ${p(chat)})::int AS "prevFirstChats",
        (SELECT count(*)::int FROM seg_users WHERE ${p(paid)}) AS "prevPayers",
        ((SELECT visits FROM visit_totals) + (SELECT visits FROM crawler_visit_totals))::int AS visits,
        (SELECT visitors FROM visit_totals) AS visitors,
        ((SELECT "prevVisits" FROM visit_totals) + (SELECT "prevVisits" FROM crawler_visit_totals))::int AS "prevVisits",
        (SELECT "prevVisitors" FROM visit_totals) AS "prevVisitors",
        (SELECT "humanVisits" FROM visit_totals) AS "humanVisits",
        (SELECT "prevHumanVisits" FROM visit_totals) AS "prevHumanVisits",
        ((SELECT "botVisits" FROM visit_totals) + (SELECT visits FROM crawler_visit_totals))::int AS "botVisits",
        ((SELECT "prevBotVisits" FROM visit_totals) + (SELECT "prevVisits" FROM crawler_visit_totals))::int AS "prevBotVisits",
        (SELECT "unknownVisits" FROM visit_totals) AS "unknownVisits",
        (SELECT "prevUnknownVisits" FROM visit_totals) AS "prevUnknownVisits"
      FROM seg
    ),
    visits_by_bucket AS (
      SELECT bucket,
        sum(visits)::int AS visits,
        sum(human_visits)::int AS human_visits,
        sum(bot_visits)::int AS bot_visits,
        sum(visitors)::int AS visitors
      FROM (
        SELECT ${bucketSql(visited, bucket)} AS bucket,
          count(*)::int AS visits,
          count(*) FILTER (WHERE seg.bot_family = ${HUMAN})::int AS human_visits,
          count(*) FILTER (WHERE ${isBot(sql`seg.bot_family`)})::int AS bot_visits,
          count(DISTINCT v.lead_id)::int AS visitors
        FROM growth_visits v JOIN seg ON seg.id = v.lead_id
        WHERE ${w(visited)}
        GROUP BY 1
        UNION ALL
        SELECT ${bucketSql(crawlerBucket, bucket)} AS bucket,
          sum(cv.visit_count)::int AS visits,
          0::int AS human_visits,
          sum(cv.visit_count)::int AS bot_visits,
          0::int AS visitors
        FROM crawler_visits cv
        WHERE (${crawlerFilter}) AND ${w(crawlerBucket)}
        GROUP BY 1
      ) combined_visits
      GROUP BY 1
    ),
    series AS (
      SELECT 'humanLeads' AS key, ${bucketSql(created, bucket)} AS bucket, count(*)::int AS value
        FROM seg WHERE ${w(created)} AND bot_family = ${HUMAN} GROUP BY 2
      UNION ALL
      SELECT 'botLeads', ${bucketSql(created, bucket)}, count(*)::int
        FROM seg WHERE ${w(created)} AND ${isBot(sql`bot_family`)} GROUP BY 2
      UNION ALL
      SELECT 'signups', ${bucketSql(signed, bucket)}, count(*)::int
        FROM seg_users WHERE ${w(signed)} GROUP BY 2
      UNION ALL
      SELECT 'firstChats', ${bucketSql(chat, bucket)}, count(DISTINCT ${PERSON})::int
        FROM seg WHERE ${w(chat)} GROUP BY 2
      UNION ALL
      SELECT 'payers', ${bucketSql(paid, bucket)}, count(*)::int
        FROM seg_users WHERE ${w(paid)} GROUP BY 2
      UNION ALL
      SELECT metric.key, v.bucket, metric.value
        FROM visits_by_bucket v
        CROSS JOIN LATERAL (VALUES
          ('visits', v.visits),
          ('humanVisits', v.human_visits),
          ('botVisits', v.bot_visits),
          ('visitors', v.visitors)
        ) AS metric(key, value)
    )
    SELECT to_jsonb(totals) AS totals,
      coalesce((SELECT jsonb_agg(to_jsonb(series)) FROM series), '[]'::jsonb) AS series
    FROM totals
  `);

  // Unfiltered signups include accounts without any lead (UNATTRIBUTED).
  const unlinked = includesUnattributedAccounts(filters)
    ? await unlinkedSignups(win)
    : { current: 0, previous: 0, buckets: [] };
  const seriesRows = [
    ...series,
    ...unlinked.buckets.map((row) => ({ key: "signups", ...row })),
  ];

  const seriesKeys = [
    "humanLeads",
    "botLeads",
    "visits",
    "humanVisits",
    "botVisits",
    "visitors",
    "signups",
    "firstChats",
    "payers",
  ] as const;

  return {
    kpis: {
      visits: kpi(totals.visits, totals.prevVisits, win),
      humanVisits: kpi(totals.humanVisits, totals.prevHumanVisits, win),
      botVisits: kpi(totals.botVisits, totals.prevBotVisits, win),
      unknownVisits: kpi(totals.unknownVisits, totals.prevUnknownVisits, win),
      visitors: kpi(totals.visitors, totals.prevVisitors, win),
      humanLeads: kpi(totals.humanLeads, totals.prevHumanLeads, win),
      botLeads: kpi(totals.botLeads, totals.prevBotLeads, win),
      unknownLeads: kpi(totals.unknownLeads, totals.prevUnknownLeads, win),
      signups: kpi(
        totals.signups + unlinked.current,
        totals.prevSignups + unlinked.previous,
        win,
      ),
      firstChats: kpi(totals.firstChats, totals.prevFirstChats, win),
      payers: kpi(totals.payers, totals.prevPayers, win),
    },
    trend: {
      buckets: win.buckets,
      series: seriesKeys.map((key) => ({
        key,
        values: fillBuckets(
          win.buckets,
          seriesRows.filter((row) => row.key === key),
        ),
      })),
    },
  };
}

/**
 * Breakdown rows by one dimension. Metrics: visits, leads, humanLeads,
 * botLeads, botShare (ratio), signups, payers.
 */
interface AcquisitionBreakdownRecord {
  key: string | null;
  visits: number;
  leads: number;
  humanLeads: number;
  botLeads: number;
  signups: number;
  payers: number;
  revenueUsd: string;
}

function acquisitionBreakdownSql(
  win: AnalyticsWindow,
  filters: LeadSegmentFilters,
  dimension: LeadDimensionValue,
): SQL {
  const w = (column: SQL): SQL => inWindowSql(column, win);
  const key = dimensionColumn(dimension);
  const crawlerDimKey =
    dimension === LeadDimension.BOT_FAMILY
      ? sql`cv.bot_family`
      : dimension === LeadDimension.DEVICE
        ? sql`${LeadDeviceFilter.BOT}`
        : null;
  const crawlerFilter = crawlerDimKey
    ? crawlerVisitsCondition(filters)
    : sql`FALSE`;
  // This CTE is reused by the lead and revenue aggregates. Keep only the
  // selected dimension and the fields they both can need.
  const segment = segmentCte(
    win,
    filters,
    sql`${key} AS key, f.id, f.user_id, f.created_at, f.signed_up_at, f.first_paid_at, f.bot_family, f.channel`,
  );
  return sql`
    WITH ${segment},
    user_revenue AS (
      SELECT p.user_id, sum(${usdSql("p.amount", "p.currency")}) AS usd
      FROM payment_transactions p
      WHERE p.status = ${PaymentStatus.SUCCEEDED} AND p.amount > 0
        AND ${w(sql`p.created_at`)}
      GROUP BY p.user_id
    ),
    row_revenue AS (
      SELECT ru.key, coalesce(sum(ur.usd), 0) AS usd
      FROM (SELECT DISTINCT key, user_id FROM seg WHERE user_id IS NOT NULL) ru
      JOIN user_revenue ur ON ur.user_id = ru.user_id
      GROUP BY ru.key
    ),
    visit_counts AS (
      SELECT v.lead_id, count(*)::int AS n FROM growth_visits v
      WHERE ${w(sql`v.visited_at`)} GROUP BY v.lead_id
    ),
    lead_rows AS (
      SELECT f.key AS key,
        coalesce(sum(vc.n), 0)::int AS visits,
        count(*) FILTER (WHERE ${w(sql`f.created_at`)})::int AS leads,
        count(*) FILTER (WHERE ${w(sql`f.created_at`)} AND f.bot_family = ${HUMAN})::int AS "humanLeads",
        count(*) FILTER (WHERE ${w(sql`f.created_at`)} AND ${isBot(sql`f.bot_family`)})::int AS "botLeads",
        count(DISTINCT f.user_id) FILTER (WHERE ${w(sql`f.signed_up_at`)})::int AS signups,
        count(DISTINCT f.user_id) FILTER (WHERE ${w(sql`f.first_paid_at`)})::int AS payers
      FROM seg f
      LEFT JOIN visit_counts vc ON vc.lead_id = f.id
      GROUP BY 1
    ),
    crawler_rows AS (
      SELECT ${crawlerDimKey ?? sql`NULL::text`} AS key,
        coalesce(sum(cv.visit_count), 0)::int AS visits
      FROM crawler_visits cv
      WHERE (${crawlerFilter}) AND ${w(sql`cv.bucket_hour`)}
      GROUP BY 1
    ),
    rows AS (
      SELECT coalesce(lr.key, cr.key) AS key,
        (coalesce(lr.visits, 0) + coalesce(cr.visits, 0))::int AS visits,
        coalesce(lr.leads, 0)::int AS leads,
        coalesce(lr."humanLeads", 0)::int AS "humanLeads",
        coalesce(lr."botLeads", 0)::int AS "botLeads",
        coalesce(lr.signups, 0)::int AS signups,
        coalesce(lr.payers, 0)::int AS payers
      FROM lead_rows lr
      FULL OUTER JOIN crawler_rows cr ON lr.key = cr.key
    )
    , report_rows AS (
      SELECT rows.*,
        round(coalesce(rr.usd, 0), 2) AS "revenueUsd",
        rows."botLeads"::float8 / nullif(rows.leads, 0) AS "botShare"
      FROM rows LEFT JOIN row_revenue rr ON rr.key IS NOT DISTINCT FROM rows.key
      WHERE rows.leads > 0 OR rows.visits > 0 OR rows.signups > 0 OR rows.payers > 0
    )
  `;
}

export async function computeAcquisitionBreakdown(
  win: AnalyticsWindow,
  filters: LeadSegmentFilters,
  dimension: LeadDimensionValue,
  limit = 50,
): Promise<BreakdownRow[]> {
  const { rows } = await db.execute<
    QueryResultRow & AcquisitionBreakdownRecord
  >(sql`
    ${acquisitionBreakdownSql(win, filters, dimension)}
    SELECT * FROM report_rows
    ORDER BY (key IS NULL), leads DESC, visits DESC, signups DESC, key
    LIMIT ${limit}
  `);
  return rows.map(toBreakdownRow);
}

function toBreakdownRow(row: AcquisitionBreakdownRecord): BreakdownRow {
  return {
    key: row.key,
    metrics: {
      visits: row.visits,
      leads: row.leads,
      humanLeads: row.humanLeads,
      botLeads: row.botLeads,
      botShare: row.leads > 0 ? row.botLeads / row.leads : 0,
      signups: row.signups,
      payers: row.payers,
      revenueUsd: Number(row.revenueUsd),
    },
  };
}

const sourceTableColumns = {
  dimension: sql`key COLLATE "C"`,
  leads: sql`leads`,
  payers: sql`payers`,
  signups: sql`signups`,
  botShare: sql`"botShare"`,
  visits: sql`visits`,
  revenueUsd: sql`"revenueUsd"`,
};

const SOURCE_TABLE_EXPORT_LIMIT = 5000;

function isSourceColumn(id: string): id is keyof typeof sourceTableColumns {
  return Object.hasOwn(sourceTableColumns, id);
}

function sourceTableSelection(query: SenseTableQuery): boolean {
  return (
    (!query.sort || isSourceColumn(query.sort.column)) &&
    (query.columns === undefined ||
      (query.columns.length > 0 && query.columns.every(isSourceColumn)))
  );
}

function sourceTableRow(
  row: AcquisitionBreakdownRecord & { revenueExact: string },
): SenseTableRow {
  return {
    key: JSON.stringify(row.key),
    cells: {
      dimension: row.key,
      leads: row.leads,
      payers: row.payers,
      signups: row.signups,
      botShare: row.leads > 0 ? row.botLeads / row.leads : null,
      visits: row.visits,
      revenueUsd: row.revenueExact,
    },
  };
}

/** One account per eligible first-touch source, including the unattributed cohort. */
function signupAccountCte(
  win: AnalyticsWindow,
  filters: LeadSegmentFilters,
  dimension: LeadDimensionValue,
  from: Date,
  to: Date,
): SQL {
  const within = (value: SQL): SQL =>
    sql`${value} >= ${utcSql(from)} AND ${value} < ${utcSql(to)}`;
  const missingKey =
    dimension === LeadDimension.CHANNEL_TYPE
      ? sql`${LeadChannelFilter.UNATTRIBUTED}`
      : sql`NULL::text`;
  return sql`
    linked_signups AS (
      SELECT DISTINCT ON (user_id)
        user_id AS account, id AS lead, signed_up_at, channel, key
      FROM seg WHERE user_id IS NOT NULL AND ${within(sql`signed_up_at`)}
      ORDER BY user_id, created_at, id
    ),
    signup_accounts AS (
      SELECT * FROM linked_signups
      ${
        includesUnattributedAccounts(filters)
          ? sql`UNION ALL SELECT u.id, NULL::uuid, u.created_at, NULL::text, ${missingKey}
          FROM ${unattributedAccounts(win)} AND ${within(sql`u.created_at`)}`
          : sql``
      }
    )`;
}

async function computeAcquisitionSourceTable(
  win: AnalyticsWindow,
  filters: LeadSegmentFilters,
  dimension: LeadDimensionValue,
  input: SenseTableQuery,
): Promise<{ sourceTable: SenseTableResult; breakdown: BreakdownRow[] }> {
  const query = normalizeSenseTableQuery(input);
  const search = query.search.trim();
  const order =
    query.sort && isSourceColumn(query.sort.column)
      ? sql`${sourceTableColumns[query.sort.column]} ${query.sort.direction === "asc" ? sql`ASC` : sql`DESC`} NULLS LAST, key COLLATE "C"`
      : sql`(key IS NULL), leads DESC, visits DESC, signups DESC, key COLLATE "C"`;
  const countOffset = sql`LEAST(${query.page - 1}, GREATEST(0, (total - 1) / ${SENSE_TABLE_PAGE_SIZE})) * ${SENSE_TABLE_PAGE_SIZE}`;
  const {
    rows: [result],
  } = await db.execute<
    QueryResultRow & {
      total: number;
      page: (AcquisitionBreakdownRecord & { revenueExact: string })[];
      legacy: AcquisitionBreakdownRecord[];
      exportRows:
        | (AcquisitionBreakdownRecord & { revenueExact: string })[]
        | null;
    }
  >(sql`
    ${acquisitionBreakdownSql(win, filters, dimension)},
    ${signupAccountCte(win, filters, dimension, win.from, win.to)},
    signup_counts AS (
      SELECT key, count(*)::int AS signups FROM signup_accounts GROUP BY key
    ),
    keys AS (SELECT key FROM report_rows UNION SELECT key FROM signup_counts),
    filtered AS (
      SELECT keys.key, coalesce(rows.visits, 0)::int AS visits,
        coalesce(rows.leads, 0)::int AS leads, coalesce(rows."humanLeads", 0)::int AS "humanLeads",
        coalesce(rows."botLeads", 0)::int AS "botLeads", rows."botShare",
        coalesce(sc.signups, 0)::int AS signups, coalesce(rows.payers, 0)::int AS payers,
        coalesce(rows."revenueUsd", 0.00) AS "revenueUsd"
      FROM keys
      LEFT JOIN report_rows rows ON coalesce(to_jsonb(rows.key), 'null'::jsonb) = coalesce(to_jsonb(keys.key), 'null'::jsonb)
      LEFT JOIN signup_counts sc ON coalesce(to_jsonb(sc.key), 'null'::jsonb) = coalesce(to_jsonb(keys.key), 'null'::jsonb)
      WHERE ${search ? sql`strpos(lower(keys.key), lower(${search})) > 0` : sql`TRUE`}
    ),
    counts AS (SELECT count(*)::int AS total FROM filtered)
    SELECT total,
      COALESCE((
        SELECT jsonb_agg(to_jsonb(legacy))
        FROM (
          SELECT * FROM report_rows
          ORDER BY (key IS NULL), leads DESC, visits DESC, signups DESC, key
          LIMIT 50
        ) legacy
      ), '[]'::jsonb) AS legacy,
      COALESCE((
        SELECT jsonb_agg(to_jsonb(page))
        FROM (
          SELECT filtered.*, "revenueUsd"::text AS "revenueExact"
          FROM filtered ORDER BY ${order}
          LIMIT ${SENSE_TABLE_PAGE_SIZE} OFFSET (SELECT ${countOffset} FROM counts)
        ) page
      ), '[]'::jsonb) AS page,
      ${
        query.export
          ? sql`CASE WHEN total <= ${SOURCE_TABLE_EXPORT_LIMIT} THEN COALESCE((
            SELECT jsonb_agg(to_jsonb(full_page))
            FROM (
              SELECT filtered.*, "revenueUsd"::text AS "revenueExact"
              FROM filtered ORDER BY ${order}
              LIMIT ${SOURCE_TABLE_EXPORT_LIMIT}
            ) full_page
          ), '[]'::jsonb) END`
          : sql`NULL::jsonb`
      } AS "exportRows"
    FROM counts
  `);
  const total = result?.total ?? 0;
  const rows = result?.page.map(sourceTableRow) ?? [];
  const breakdown = result?.legacy.map(toBreakdownRow) ?? [];
  if (!query.export) {
    return { sourceTable: { total, rows }, breakdown };
  }
  if (!result?.exportRows) {
    return { sourceTable: { total, rows, exportState: "limit" }, breakdown };
  }

  const csv = senseTableCsv(
    [...new Set(query.columns ?? Object.keys(sourceTableColumns))],
    result.exportRows.map(sourceTableRow),
    {
      source: acquisitionSourceDescriptor.id,
      currency: "USD",
      currencyScale: "decimal",
      from: win.from.toISOString(),
      toExclusive: win.to.toISOString(),
      timezone: "UTC",
      scope: "instance",
      dimension,
      filters: JSON.stringify(pickSegmentFilters(filters)),
      search,
    },
  );
  return { sourceTable: { total, rows, csv }, breakdown };
}

async function computeSignupEvidence(
  win: AnalyticsWindow,
  filters: LeadSegmentFilters,
  dimension: LeadDimensionValue,
  evidence: NonNullable<AcquisitionReportRequestOutput["evidence"]>,
): Promise<NonNullable<AcquisitionReportResponseOutput["signupEvidence"]>> {
  const bucket = evidence.bucket
    ? senseBucketInterval(win, evidence.bucket)
    : null;
  const from = bucket ? new Date(bucket.from) : win.from;
  const to = bucket ? new Date(bucket.to) : win.to;
  const segment = segmentCte(
    win,
    filters,
    sql`f.id, f.user_id, f.created_at, f.signed_up_at, f.first_paid_at, f.channel, ${dimensionColumn(dimension)} AS key`,
  );
  const within = (value: SQL): SQL =>
    sql`${value} >= ${utcSql(from)} AND ${value} < ${utcSql(to)}`;
  const sourceCondition = evidence.sourceMissing
    ? sql`key IS NULL`
    : evidence.sourceKey === undefined
      ? sql`TRUE`
      : sql`key = ${evidence.sourceKey}`;
  const payer = evidence.metric === "payers";
  const event = payer ? sql`first_paid_at` : sql`signed_up_at`;
  const evidenceAccounts =
    payer || evidence.breakdown
      ? sql`
      SELECT DISTINCT ON (user_id)
        user_id AS account, id AS lead, ${event} AS occurred_at, channel
      FROM seg
      WHERE user_id IS NOT NULL AND ${sourceCondition} AND ${within(event)}
        ${
          payer && !evidence.breakdown
            ? sql`AND user_id IN (SELECT user_id FROM seg_users WHERE ${within(event)})`
            : sql``
        }
      ORDER BY user_id, ${event}, created_at, id`
      : sql`
      SELECT account, lead, signed_up_at AS occurred_at, channel
      FROM signup_accounts WHERE ${sourceCondition}`;
  const pageSize = SENSE_TABLE_PAGE_SIZE;
  const requestedPage = evidence.page ?? 1;
  const {
    rows: [result],
  } = await db.execute<
    QueryResultRow & {
      total: number;
      page: number;
      records: {
        accountId: string;
        leadId: string | null;
        signedUpAt?: string;
        firstPaidAt?: string;
        channel: string | null;
      }[];
    }
  >(sql`
    WITH ${segment},
    ${signupAccountCte(win, filters, dimension, from, to)},
    selected_accounts AS (${evidenceAccounts}),
    counts AS (
      SELECT count(*)::int AS total,
        LEAST(${requestedPage}, GREATEST(1, (count(*)::int - 1) / ${pageSize} + 1))::int AS page
      FROM selected_accounts
    )
    SELECT total, page, coalesce((
      SELECT jsonb_agg(to_jsonb(records)) FROM (
        SELECT account AS "accountId", lead AS "leadId",
          to_char(occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${payer ? sql`"firstPaidAt"` : sql`"signedUpAt"`}, channel
        FROM selected_accounts
        ORDER BY occurred_at DESC, account
        LIMIT ${pageSize} OFFSET (SELECT (page - 1) * ${pageSize} FROM counts)
      ) records
    ), '[]'::jsonb) AS records
    FROM counts
  `);
  return {
    bucket: evidence.bucket,
    page: result?.page ?? 1,
    result: {
      total: result?.total ?? 0,
      rows:
        result?.records.map((record) => ({
          key: record.accountId,
          cells: {
            accountId: record.accountId,
            leadId: record.leadId,
            channel: record.channel,
            ...(record.signedUpAt && { signedUpAt: record.signedUpAt }),
            ...(record.firstPaidAt && { firstPaidAt: record.firstPaidAt }),
          },
        })) ?? [],
    },
  };
}

/**
 * Signups in the window per first-touch channel type (LeadChannelFilter key),
 * one row per user with the same rule as kpis.signups, so the values sum to it.
 */
export async function computeSignupsByChannel(
  win: AnalyticsWindow,
): Promise<Map<string, number>> {
  const { rows } = await db.execute<
    QueryResultRow & { key: string; signups: number }
  >(sql`
    WITH first_signup AS (
      SELECT DISTINCT ON (u.id) u.id, j.first_channel_type AS channel_type
      FROM leads l
      LEFT JOIN growth_journeys j ON j.lead_id = l.id
      JOIN users u ON u.id = coalesce(j.user_id, l.converted_user_id)
      WHERE ${inWindowSql(sql`u.created_at`, win)} AND l.created_at < ${utcSql(win.to)}
      ORDER BY u.id, l.created_at, l.id
    ), counts AS (
      SELECT ${dimensionColumn(LeadDimension.CHANNEL_TYPE)} AS key, count(*) AS n
      FROM first_signup f GROUP BY 1
      UNION ALL
      SELECT ${LeadChannelFilter.UNATTRIBUTED}, count(*)
      FROM ${unattributedAccounts(win)} AND ${inWindowSql(sql`u.created_at`, win)}
      HAVING count(*) > 0
    )
    SELECT key, sum(n)::int AS signups FROM counts GROUP BY key
  `);
  return new Map(rows.map((row) => [row.key, row.signups]));
}

/** Earliest tracked visit / journey (tells the operator what the data covers). */
async function coverage(): Promise<{
  visitsSince: string | null;
  journeysSince: string | null;
}> {
  const {
    rows: [row],
  } = await db.execute<
    QueryResultRow & {
      visitsSince: string | null;
      journeysSince: string | null;
    }
  >(sql`
    SELECT to_char(min(visited_at), 'YYYY-MM-DD') AS "visitsSince",
      (SELECT to_char(min(first_touch_at), 'YYYY-MM-DD') FROM growth_journeys) AS "journeysSince"
    FROM growth_visits
  `);
  return {
    visitsSince: row?.visitsSince ?? null,
    journeysSince: row?.journeysSince ?? null,
  };
}

export interface PrimaryLanguageCount {
  language: string;
  count: number;
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Count non-bot leads per primary browser language (`leads.accept_language`)
 * over the last 30 days, independent of URL locale.
 */
export async function computePrimaryLanguagesLast30Days(
  now: Date = new Date(),
  limit = 50,
): Promise<PrimaryLanguageCount[]> {
  const since = new Date(now.getTime() - THIRTY_DAYS_MS);
  const { rows } = await db.execute<
    QueryResultRow & { language: string; count: number }
  >(sql`
    SELECT f.browser_language AS language, count(*)::int AS count
    FROM (${leadFactsSql(sql`
      l.created_at >= ${utcSql(since)}
      AND l.created_at <= ${utcSql(now)}
      AND NOT l.is_bot
      AND l.accept_language IS NOT NULL
    `)}) f
    WHERE ${notBotFamilySql(sql`f.bot_family`)}
    GROUP BY f.browser_language
    ORDER BY count DESC, f.browser_language ASC
    LIMIT ${limit}
  `);
  return rows;
}

const DAY_MS = 86_400_000;

async function computeTodayPace(
  filters: LeadSegmentFilters,
  now: Date = new Date(),
): Promise<NonNullable<AcquisitionReportResponseOutput["todayPace"]>> {
  const todayStart = utcDay(now);
  const elapsedMs = Math.max(0, now.getTime() - todayStart.getTime());
  const yesterdayStart = new Date(todayStart.getTime() - DAY_MS);
  const yesterdaySameTime = new Date(yesterdayStart.getTime() + elapsedMs);
  const paceWin: AnalyticsWindow = {
    from: todayStart,
    to: now,
    previousFrom: yesterdayStart,
    previousTo: yesterdaySameTime,
    bucket: "day",
    buckets: [toDayKey(todayStart)],
    range: "analytics.range.custom",
  };
  const segment = segmentCte(
    paceWin,
    filters,
    sql`f.id, f.user_id, f.created_at, f.signed_up_at, f.first_paid_at, f.bot_family`,
  );
  const inToday = (column: SQL): SQL =>
    sql`${column} >= ${utcSql(todayStart)} AND ${column} < ${utcSql(now)}`;
  const inYesterdaySame = (column: SQL): SQL =>
    sql`${column} >= ${utcSql(yesterdayStart)} AND ${column} < ${utcSql(yesterdaySameTime)}`;
  const {
    rows: [row],
  } = await db.execute<
    QueryResultRow & {
      humanVisits: number;
      signups: number;
      payers: number;
      yesterdaySignups: number;
      yesterdayPayers: number;
    }
  >(sql`
    WITH ${segment}
    SELECT
      (SELECT count(*)::int FROM growth_visits v JOIN seg ON seg.id = v.lead_id
        WHERE seg.bot_family = ${HUMAN} AND ${inToday(sql`v.visited_at`)}) AS "humanVisits",
      (SELECT count(*)::int FROM seg_users WHERE ${inToday(sql`signed_up_at`)}) AS signups,
      (SELECT count(*)::int FROM seg_users WHERE ${inToday(sql`first_paid_at`)}) AS payers,
      (SELECT count(*)::int FROM seg_users WHERE ${inYesterdaySame(sql`signed_up_at`)}) AS "yesterdaySignups",
      (SELECT count(*)::int FROM seg_users WHERE ${inYesterdaySame(sql`first_paid_at`)}) AS "yesterdayPayers"
  `);

  let unlinkedToday = 0;
  let unlinkedYesterday = 0;
  if (includesUnattributedAccounts(filters)) {
    const {
      rows: [unlinked],
    } = await db.execute<
      QueryResultRow & { today: number; yesterday: number }
    >(sql`
      SELECT
        count(*) FILTER (WHERE ${inToday(sql`u.created_at`)})::int AS today,
        count(*) FILTER (WHERE ${inYesterdaySame(sql`u.created_at`)})::int AS yesterday
      FROM ${unattributedAccounts(paceWin)}
        AND (${inToday(sql`u.created_at`)} OR ${inYesterdaySame(sql`u.created_at`)})
    `);
    unlinkedToday = unlinked?.today ?? 0;
    unlinkedYesterday = unlinked?.yesterday ?? 0;
  }

  return {
    day: toDayKey(todayStart),
    asOfUtc: now.toISOString().slice(11, 16),
    humanVisits: row?.humanVisits ?? 0,
    signups: (row?.signups ?? 0) + unlinkedToday,
    payers: row?.payers ?? 0,
    yesterdaySameHoursSignups: (row?.yesterdaySignups ?? 0) + unlinkedYesterday,
    yesterdaySameHoursPayers: row?.yesterdayPayers ?? 0,
  };
}

async function computeSourceComparisonAndCoverage(
  win: AnalyticsWindow,
  filters: LeadSegmentFilters,
  dimension: LeadDimensionValue,
): Promise<{
  sourceComparison: SourceComparisonRow[];
  attributionCoverage: NonNullable<
    AcquisitionReportResponseOutput["attributionCoverage"]
  >;
}> {
  const key = dimensionColumn(dimension);
  const segment = segmentCte(
    win,
    filters,
    sql`${key} AS key, f.id, f.user_id, f.created_at, f.signed_up_at, f.first_paid_at, f.bot_family, f.channel, f.channel_type, f.campaign, f.ref_code`,
  );
  const w = (column: SQL): SQL => inWindowSql(column, win);
  const p = (column: SQL): SQL => inPreviousWindowSql(column, win);
  const missingKey =
    dimension === LeadDimension.CHANNEL_TYPE
      ? sql`${LeadChannelFilter.UNATTRIBUTED}`
      : sql`NULL::text`;
  const hasPrevious = Boolean(win.previousFrom && win.previousTo);

  const {
    rows: [result],
  } = await db.execute<
    QueryResultRow & {
      totalSignups: number;
      unknownSignups: number;
      sources: Array<{
        key: string | null;
        humanVisits: number;
        signups: number;
        previousSignups: number;
        payers: number;
        previousPayers: number;
        revenueUsd: number;
        isCreatorOrCampaign: boolean;
      }>;
    }
  >(sql`
    WITH ${segment},
    current_linked_signups AS (
      SELECT DISTINCT ON (user_id)
        user_id AS account, key, channel, channel_type, campaign, ref_code
      FROM seg WHERE user_id IS NOT NULL AND ${w(sql`signed_up_at`)}
      ORDER BY user_id, created_at, id
    ),
    current_signups AS (
      SELECT account, key, channel, channel_type, campaign, ref_code FROM current_linked_signups
      ${
        includesUnattributedAccounts(filters)
          ? sql`UNION ALL SELECT u.id, ${missingKey}, NULL::text, NULL::text, NULL::text, NULL::text
          FROM ${unattributedAccounts(win)} AND ${w(sql`u.created_at`)}`
          : sql``
      }
    ),
    prev_linked_signups AS (
      SELECT DISTINCT ON (user_id)
        user_id AS account, key
      FROM seg WHERE user_id IS NOT NULL AND ${hasPrevious ? p(sql`signed_up_at`) : sql`FALSE`}
      ORDER BY user_id, created_at, id
    ),
    prev_signups AS (
      SELECT account, key FROM prev_linked_signups
      ${
        hasPrevious && includesUnattributedAccounts(filters)
          ? sql`UNION ALL SELECT u.id, ${missingKey}
          FROM ${unattributedAccounts(win)} AND ${p(sql`u.created_at`)}`
          : sql``
      }
    ),
    curr_signup_counts AS (
      SELECT key, count(*)::int AS signups,
        bool_or(campaign IS NOT NULL OR ref_code IS NOT NULL OR channel_type IN ('campaign', 'referral')) AS creator_flag
      FROM current_signups GROUP BY key
    ),
    prev_signup_counts AS (
      SELECT key, count(*)::int AS signups
      FROM prev_signups GROUP BY key
    ),
    human_visit_counts AS (
      SELECT seg.key, count(*)::int AS visits
      FROM growth_visits v JOIN seg ON seg.id = v.lead_id
      WHERE seg.bot_family = ${HUMAN} AND ${w(sql`v.visited_at`)}
      GROUP BY seg.key
    ),
    payer_counts AS (
      SELECT key,
        count(DISTINCT user_id) FILTER (WHERE ${w(sql`first_paid_at`)})::int AS payers,
        count(DISTINCT user_id) FILTER (WHERE ${hasPrevious ? p(sql`first_paid_at`) : sql`FALSE`})::int AS prev_payers,
        bool_or(campaign IS NOT NULL OR ref_code IS NOT NULL OR channel_type IN ('campaign', 'referral')) AS creator_flag
      FROM seg
      WHERE user_id IS NOT NULL AND (${w(sql`first_paid_at`)} OR ${hasPrevious ? p(sql`first_paid_at`) : sql`FALSE`})
      GROUP BY key
    ),
    user_revenue AS (
      SELECT pt.user_id, sum(${usdSql("pt.amount", "pt.currency")}) AS usd
      FROM payment_transactions pt
      WHERE pt.status = ${PaymentStatus.SUCCEEDED} AND pt.amount > 0
        AND ${w(sql`pt.created_at`)}
      GROUP BY pt.user_id
    ),
    row_revenue AS (
      SELECT ru.key, coalesce(sum(ur.usd), 0) AS usd
      FROM (SELECT DISTINCT key, user_id FROM seg WHERE user_id IS NOT NULL) ru
      JOIN user_revenue ur ON ur.user_id = ru.user_id
      GROUP BY ru.key
    ),
    all_keys AS (
      SELECT key FROM curr_signup_counts
      UNION SELECT key FROM prev_signup_counts
      UNION SELECT key FROM human_visit_counts
      UNION SELECT key FROM payer_counts
    ),
    combined AS (
      SELECT
        ak.key,
        coalesce(hv.visits, 0)::int AS "humanVisits",
        coalesce(cs.signups, 0)::int AS signups,
        coalesce(ps.signups, 0)::int AS "previousSignups",
        coalesce(pc.payers, 0)::int AS payers,
        coalesce(pc.prev_payers, 0)::int AS "previousPayers",
        round(coalesce(rr.usd, 0), 2)::float8 AS "revenueUsd",
        coalesce(cs.creator_flag, pc.creator_flag, false) AS "isCreatorOrCampaign"
      FROM all_keys ak
      LEFT JOIN human_visit_counts hv ON hv.key IS NOT DISTINCT FROM ak.key
      LEFT JOIN curr_signup_counts cs ON cs.key IS NOT DISTINCT FROM ak.key
      LEFT JOIN prev_signup_counts ps ON ps.key IS NOT DISTINCT FROM ak.key
      LEFT JOIN payer_counts pc ON pc.key IS NOT DISTINCT FROM ak.key
      LEFT JOIN row_revenue rr ON rr.key IS NOT DISTINCT FROM ak.key
      WHERE coalesce(hv.visits, 0) > 0
        OR coalesce(cs.signups, 0) > 0
        OR coalesce(ps.signups, 0) > 0
        OR coalesce(pc.payers, 0) > 0
    ),
    coverage_stats AS (
      SELECT
        count(*)::int AS "totalSignups",
        count(*) FILTER (
          WHERE channel IS NULL OR lower(channel) = 'direct' OR channel_type = 'direct'
        )::int AS "unknownSignups"
      FROM current_signups
    )
    SELECT
      coverage_stats."totalSignups",
      coverage_stats."unknownSignups",
      coalesce((
        SELECT jsonb_agg(to_jsonb(ordered)) FROM (
          SELECT * FROM combined
          ORDER BY abs(signups - "previousSignups") DESC, signups DESC, "humanVisits" DESC, key NULLS LAST
          LIMIT 50
        ) ordered
      ), '[]'::jsonb) AS sources
    FROM coverage_stats
  `);

  const totalSignups = result?.totalSignups ?? 0;
  const unknownSignups = result?.unknownSignups ?? 0;
  const knownShare =
    totalSignups > 0 ? (totalSignups - unknownSignups) / totalSignups : null;
  const unknownShare = totalSignups > 0 ? unknownSignups / totalSignups : null;

  return {
    sourceComparison: (result?.sources ?? []).map((row) => ({
      ...row,
      revenueUsd: row.revenueUsd,
    })),
    attributionCoverage: {
      totalSignups,
      unknownSignups,
      knownShare,
      unknownShare,
    },
  };
}

export async function resolveLeadWindow(
  data: Parameters<typeof resolveCompleteLeadWindow>[0],
): Promise<AnalyticsWindow> {
  return resolveCompleteLeadWindow(data, new Date(), await leadDataFloor());
}

export class AcquisitionReportRepository {
  static async getReport(
    data: AcquisitionReportRequestOutput,
    t: AcquisitionReportT,
    logger: EndpointLogger,
    actor: { user: JwtPayloadType; platform: Platform },
  ): Promise<ResponseType<AcquisitionReportResponseOutput>> {
    const dimension = data.dimension ?? LeadDimension.CHANNEL;
    const reportStartedAt = performance.now();
    let failedQuery: { phase: string; elapsedMs: number } | undefined;
    const reportQuery = <T>(
      phase:
        | "window"
        | "core"
        | "breakdown"
        | "agents"
        | "browserLanguages"
        | "coverage"
        | "todayPace"
        | "sourceComparison"
        | "sourceTable"
        | "signupEvidence",
      query: Promise<T>,
    ): Promise<T> => {
      const queryStartedAt = performance.now();
      return query.catch((error) => {
        failedQuery ??= {
          phase,
          elapsedMs: Math.round(performance.now() - queryStartedAt),
        };
        return Promise.reject(error);
      });
    };
    let reportWindow: AnalyticsWindow | undefined;
    try {
      if (actor.user.isPublic || !actor.user.roles.includes(UserRole.ADMIN)) {
        return fail({
          message: t("get.errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }
      if (data.table && !sourceTableSelection(data.table)) {
        return fail({
          message: t("get.errors.validation.title"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      const resolved = await reportQuery("window", resolveLeadWindow(data));
      const win =
        data.compare === "none"
          ? { ...resolved, previousFrom: null, previousTo: null }
          : resolved;
      reportWindow = win;
      if (
        (data.evidence?.bucket &&
          !senseBucketInterval(win, data.evidence.bucket)) ||
        (data.evidence?.sourceMissing && data.evidence.sourceKey !== undefined)
      ) {
        return fail({
          message: t("get.errors.validation.title"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      const senseQuery = {
        ...senseQueryFromAnalyticsWindow(win),
        dimension,
        filters: Object.entries(pickSegmentFilters(data)).flatMap(
          ([column, value]) =>
            typeof value === "string"
              ? [{ column, operator: "equals" as const, value }]
              : [],
        ),
      };
      const read = async (
        input: AcquisitionReportRequestOutput,
      ): Promise<ResponseType<AcquisitionReportResponseOutput>> => {
        const sourceTableQuery = input.table
          ? reportQuery(
              "sourceTable",
              computeAcquisitionSourceTable(win, input, dimension, input.table),
            )
          : reportQuery(
              "breakdown",
              computeAcquisitionBreakdown(win, input, dimension),
            ).then((breakdown) => ({ breakdown, sourceTable: undefined }));
        const [
          core,
          { breakdown, sourceTable },
          agents,
          browserLanguagesLast30Days,
          dataCoverage,
          todayPace,
          { sourceComparison, attributionCoverage },
          signupEvidence,
        ] = await Promise.all([
          reportQuery("core", computeAcquisitionCore(win, input)),
          sourceTableQuery,
          dimension === LeadDimension.BOT_FAMILY
            ? sourceTableQuery.then((result) => result.breakdown.slice(0, 20))
            : reportQuery(
                "agents",
                computeAcquisitionBreakdown(
                  win,
                  input,
                  LeadDimension.BOT_FAMILY,
                  20,
                ),
              ),
          reportQuery("browserLanguages", computePrimaryLanguagesLast30Days()),
          reportQuery("coverage", coverage()),
          reportQuery("todayPace", computeTodayPace(input)),
          reportQuery(
            "sourceComparison",
            computeSourceComparisonAndCoverage(win, input, dimension),
          ),
          input.evidence
            ? reportQuery(
                "signupEvidence",
                computeSignupEvidence(win, input, dimension, input.evidence),
              )
            : undefined,
        ]);
        const visitsCoverage = dataCoverage.visitsSince
          ? `${dataCoverage.visitsSince}T00:00:00.000Z`
          : null;
        return success({
          dimensionUsed: dimension,
          window: serializeWindow(win),
          kpis: core.kpis,
          trend: core.trend,
          breakdown,
          agents,
          browserLanguagesLast30Days,
          coverage: dataCoverage,
          todayPace,
          attributionCoverage,
          sourceComparison,
          sourceTable,
          signupEvidence,
          sense: {
            source: acquisitionSourceDescriptor,
            metrics: acquisitionMetrics,
            context: {
              range: senseQuery.range,
              timezone: senseQuery.timezone,
              granularity: senseQuery.granularity,
              comparison: senseQuery.comparison,
              dimension,
              filters: senseQuery.filters,
              sourceVersion: acquisitionSourceDescriptor.version,
              coverage: Object.fromEntries(
                [
                  "visits",
                  "human-visits",
                  "bot-visits",
                  "unknown-visits",
                  "visitors",
                ].map((metric) => [
                  `acquisition.${metric}`,
                  {
                    state:
                      visitsCoverage === null ||
                      visitsCoverage >= senseQuery.range.to
                        ? ("missing" as const)
                        : visitsCoverage > senseQuery.range.from
                          ? ("partial" as const)
                          : ("ready" as const),
                    coveredFrom: visitsCoverage,
                    watermark: null,
                  },
                ]),
              ),
            },
          },
        });
      };

      return await readSenseMetric(
        {
          descriptor: acquisitionSourceDescriptor,
          input: definition.GET.requestSchema,
          result: definition.GET.responseSchema,
          canRead: ({ user, companyId }) =>
            !user.isPublic &&
            user.roles.includes(UserRole.ADMIN) &&
            companyId === undefined,
          read,
        },
        actor,
        senseQuery,
        data,
        {
          invalid: () =>
            fail({
              message: t("get.errors.validation.title"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            }),
          forbidden: () =>
            fail({
              message: t("get.errors.forbidden.title"),
              errorType: ErrorResponseTypes.FORBIDDEN,
            }),
          invalidResult: () =>
            fail({
              message: t("get.errors.server.title"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            }),
        },
      );
    } catch (error) {
      logger.error("Acquisition report failed", {
        ...databaseFailureDiagnostics(parseError(error)),
        queryPhase: failedQuery?.phase ?? "window",
        queryElapsedMs: failedQuery?.elapsedMs,
        reportElapsedMs: Math.round(performance.now() - reportStartedAt),
        dimension,
        queryDimension:
          failedQuery?.phase === "agents"
            ? LeadDimension.BOT_FAMILY
            : dimension,
        range: reportWindow?.range ?? data.range,
        bucketCount: reportWindow?.buckets.length,
        hasSegmentFilters: hasSegmentFilters(data),
      });
      return fail({
        message: t("get.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
