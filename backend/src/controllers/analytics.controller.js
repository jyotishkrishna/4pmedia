import { z } from "zod";
import { query } from "../config/db.js";
import { eventSchema, visitorProfileSchema } from "../validators/analytics.validators.js";

const daysSchema = z.coerce.number().int().min(1).max(365).default(30);

export async function createEvent(req, res, next) {
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid analytics event",
      details: parsed.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
    });
  }
  try {
    const { visitor_id, event_type, target_type, target_id, page_path } = parsed.data;
    await query(
      `INSERT INTO analytics_events (visitor_id, event_type, target_type, target_id, page_path)
       VALUES ($1, $2, $3, $4, $5)`,
      [visitor_id, event_type, target_type, target_id || null, page_path || "/"],
    );
    if (event_type === "business_profile_view" && target_type === "business" && target_id) {
      await query(
        `UPDATE directory_listings SET profile_views = profile_views + 1
         WHERE id = $1 AND status = 'published'`,
        [target_id],
      );
    }
    // Ad impression/click counters are owned by the ad-serving endpoints (ad_events,
    // with per-visitor cooldown). Incrementing ad_campaigns from this anonymous,
    // unauthenticated stream let anyone inflate billed ad metrics at will.
    res.status(202).json({ accepted: true });
  } catch (error) {
    next(error);
  }
}

export async function createVisitorProfile(req, res, next) {
  const parsed = visitorProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid visitor profile",
      details: parsed.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
    });
  }
  try {
    const {
      visitor_id,
      name,
      email,
      phone,
      interest,
      behavior_tracking_consent,
    } = parsed.data;
    const linkedVisitorId = behavior_tracking_consent ? visitor_id : null;
    const result = await query(
      `INSERT INTO visitor_profiles
         (visitor_id, name, email, phone, interest, behavior_tracking_consent, consented_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (visitor_id) WHERE visitor_id IS NOT NULL
       DO UPDATE SET name = EXCLUDED.name,
                     email = EXCLUDED.email,
                     phone = EXCLUDED.phone,
                     interest = EXCLUDED.interest,
                     behavior_tracking_consent = EXCLUDED.behavior_tracking_consent,
                     consented_at = now(),
                     updated_at = now()
       RETURNING id`,
      [linkedVisitorId, name, email, phone, interest, behavior_tracking_consent],
    );
    res.status(201).json({ item: result.rows[0], message: "तपाईंको विवरण सुरक्षित गरियो।" });
  } catch (error) {
    next(error);
  }
}

export async function listVisitorProfiles(_req, res, next) {
  try {
    const { rows } = await query(
      `SELECT profiles.id, profiles.name, profiles.email, profiles.phone,
              profiles.interest, profiles.behavior_tracking_consent,
              profiles.created_at,
              COUNT(events.id) FILTER (WHERE events.event_type = 'page_view')::int AS page_views,
              COUNT(events.id) FILTER (WHERE events.event_type = 'click')::int AS clicks,
              COUNT(events.id) FILTER (WHERE events.event_type = 'scroll_50')::int AS scroll_50s,
              MAX(events.created_at) AS last_activity_at
       FROM (
         -- Pick the 100 newest profiles first so only their events are aggregated
         -- (previously every profile's events were grouped, then 100 kept).
         SELECT * FROM visitor_profiles ORDER BY created_at DESC LIMIT 100
       ) profiles
       LEFT JOIN analytics_events events ON events.visitor_id = profiles.visitor_id
       GROUP BY profiles.id, profiles.name, profiles.email, profiles.phone, profiles.interest,
                profiles.behavior_tracking_consent, profiles.created_at
       ORDER BY profiles.created_at DESC`,
    );
    res.json({ items: rows });
  } catch (error) {
    next(error);
  }
}

export async function summary(req, res, next) {
  const parsedDays = daysSchema.safeParse(req.query.days ?? 30);
  if (!parsedDays.success) return res.status(400).json({ error: "days must be between 1 and 365" });
  try {
    // The five aggregates are independent; run them concurrently.
    const [{ rows }, news, premium, storage, ads] = await Promise.all([query(
      `SELECT
         COUNT(*) FILTER (WHERE event_type = 'page_view')::int AS page_views,
         COUNT(*) FILTER (WHERE event_type = 'click')::int AS clicks,
         COUNT(*) FILTER (WHERE event_type = 'scroll_50')::int AS scroll_50s,
         COUNT(DISTINCT visitor_id)::int AS visitors,
         COUNT(*) FILTER (WHERE event_type = 'news_click')::int AS news_clicks,
         COUNT(*) FILTER (WHERE event_type = 'business_profile_view')::int AS business_profile_views,
         COUNT(*) FILTER (WHERE event_type = 'job_application_click')::int AS job_application_clicks,
         COUNT(*) FILTER (WHERE event_type = 'buysell_enquiry_click')::int AS buysell_enquiries,
         COUNT(*) FILTER (WHERE event_type = 'contact_call_click')::int AS call_clicks,
         COUNT(*) FILTER (WHERE event_type = 'contact_whatsapp_click')::int AS whatsapp_clicks,
         COUNT(*) FILTER (WHERE event_type = 'website_click')::int AS website_clicks,
         COUNT(*) FILTER (WHERE event_type = 'ad_impression')::int AS ad_impressions,
         COUNT(*) FILTER (WHERE event_type = 'ad_click')::int AS ad_clicks
       FROM analytics_events
       WHERE created_at >= now() - ($1::int * interval '1 day')`,
      [parsedDays.data],
    ),
    query(
      `SELECT COALESCE(articles.title, 'News item') AS title,
              COUNT(*)::int AS clicks
       FROM analytics_events
       LEFT JOIN articles ON articles.id = analytics_events.target_id
       WHERE analytics_events.created_at >= now() - ($1::int * interval '1 day')
         AND analytics_events.event_type = 'news_click'
       GROUP BY articles.title
       ORDER BY clicks DESC
       LIMIT 10`,
      [parsedDays.data],
    ),
    query(
      `SELECT COUNT(*)::int AS conversions
       FROM payment_transactions
       WHERE status = 'success' AND purpose = 'premium'
         AND transaction_type = 'payment'
         AND created_at >= now() - ($1::int * interval '1 day')`,
      [parsedDays.data],
    ),
    query(
      `SELECT COUNT(*)::int AS file_count,
              COALESCE(SUM(size_bytes), 0)::bigint AS bytes_used
       FROM files`,
    ),
    // Advertising metrics come from the ad serving tables (ad_events), not the
    // generic analytics_events stream, so the dashboard shows real ad delivery.
    query(
      `SELECT COUNT(*) FILTER (WHERE event_type = 'impression')::int AS ad_impressions,
              COUNT(*) FILTER (WHERE event_type = 'click')::int AS ad_clicks
       FROM ad_events
       WHERE created_at >= now() - ($1::int * interval '1 day')`,
      [parsedDays.data],
    )]);
    res.json({
      days: parsedDays.data,
      metrics: {
        ...rows[0],
        ad_impressions: ads.rows[0].ad_impressions,
        ad_clicks: ads.rows[0].ad_clicks,
        premium_conversions: premium.rows[0].conversions,
      },
      top_news: news.rows,
      storage: storage.rows[0],
    });
  } catch (error) {
    next(error);
  }
}

function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function exportReport(req, res, next) {
  const parsedDays = daysSchema.safeParse(req.query.days ?? 30);
  if (!parsedDays.success) return res.status(400).json({ error: "days must be between 1 and 365" });
  try {
    const [summaryResult, topNews] = await Promise.all([
      query(
        `SELECT event_type, COUNT(*)::int AS total,
                COUNT(DISTINCT visitor_id)::int AS visitors
         FROM analytics_events
         WHERE created_at >= now() - ($1::int * interval '1 day')
         GROUP BY event_type ORDER BY event_type`,
        [parsedDays.data],
      ),
      query(
        `SELECT COALESCE(articles.title, 'News item') AS title,
                COUNT(*)::int AS clicks
         FROM analytics_events
         LEFT JOIN articles ON articles.id = analytics_events.target_id
         WHERE analytics_events.created_at >= now() - ($1::int * interval '1 day')
           AND analytics_events.event_type = 'news_click'
         GROUP BY articles.title ORDER BY clicks DESC`,
        [parsedDays.data],
      ),
    ]);
    const rows = [
      ["report", "days", "count", "visitors"],
      ...summaryResult.rows.map((row) => [row.event_type, parsedDays.data, row.total, row.visitors]),
      ...topNews.rows.map((row) => ["news_performance", row.title, row.clicks, ""]),
    ];
    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    res.type("text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="4p-analytics-${parsedDays.data}-days.csv"`);
    res.send(`\uFEFF${csv}`);
  } catch (error) {
    next(error);
  }
}
