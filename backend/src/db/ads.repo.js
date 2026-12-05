import { randomUUID } from "node:crypto";
import { query, withTransaction } from "../config/db.js";

async function lockPlacement(client, placement) {
  const result = await client.query(
    "SELECT * FROM ad_spaces WHERE placement_key = $1 FOR UPDATE",
    [placement],
  );
  if (!result.rows[0] || !result.rows[0].is_active) {
    throw Object.assign(new Error("This ad placement is not currently available"), { status: 409 });
  }
  return result.rows[0];
}

async function releaseAbandonedBookings(client, placement) {
  await client.query(
    `UPDATE ad_campaigns
     SET status = 'inactive'
     WHERE ad_space = $1 AND status = 'pending'
       AND payment_id IS NOT NULL
       AND created_at < now() - interval '30 minutes'
       AND EXISTS (
         SELECT 1 FROM payment_transactions
         WHERE payment_transactions.id = ad_campaigns.payment_id
           AND payment_transactions.status <> 'success'
       )`,
    [placement],
  );
}

/** True when an exclusive placement already has a live booking overlapping these dates. */
export async function hasOverlappingBooking(client, placement, startDate, endDate, excludedId = null) {
  const overlap = await client.query(
    `SELECT id FROM ad_campaigns
     WHERE ad_space = $1
       AND EXISTS (SELECT 1 FROM ad_spaces WHERE placement_key = $1 AND exclusive_booking = TRUE)
       AND status IN ('pending', 'active')
       AND approval_status <> 'rejected'
       AND daterange(start_date, end_date, '[]') && daterange($2::date, $3::date, '[]')
       AND ($4::uuid IS NULL OR id <> $4)
     LIMIT 1`,
    [placement, startDate, endDate, excludedId],
  );
  return Boolean(overlap.rows[0]);
}

export async function assertNoOverlap(client, placement, startDate, endDate, excludedId = null) {
  if (await hasOverlappingBooking(client, placement, startDate, endDate, excludedId)) {
    throw Object.assign(new Error("The selected placement is already booked for part of these dates"), { status: 409 });
  }
}

export async function createCampaign(data) {
  return withTransaction(async (client) => {
    const space = await lockPlacement(client, data.ad_space);
    await releaseAbandonedBookings(client, data.ad_space);
    await assertNoOverlap(client, data.ad_space, data.start_date, data.end_date);
    const days = Math.floor((Date.parse(`${data.end_date}T00:00:00Z`) - Date.parse(`${data.start_date}T00:00:00Z`)) / 86400000) + 1;
    const amount = Math.round(Number(space.daily_price) * days * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      throw Object.assign(new Error("Online booking is not available for this placement; contact 4P for pricing"), { status: 409 });
    }
    if (amount > 9999999999.99) {
      throw Object.assign(new Error("The campaign total exceeds the supported payment limit; contact 4P for a shorter booking"), { status: 400 });
    }
    const paymentRef = `AD-${randomUUID()}`;
    const paymentResult = await client.query(
      `INSERT INTO payment_transactions
         (payment_ref, customer_name, customer_email, purpose, amount, currency, gateway, status, invoice_number, notes)
       VALUES ($1, $2, $3, 'advertising', $4, 'NPR', $5, 'pending', $6, $7)
       RETURNING id`,
      [
        paymentRef,
        data.advertiser_name,
        data.advertiser_email || null,
        amount,
        data.gateway,
        `INV-${randomUUID()}`,
        `Advertising campaign payment for ${data.title}`,
      ],
    );
    const campaignResult = await client.query(
      `INSERT INTO ad_campaigns
         (title, advertiser_name, advertiser_email, advertiser_phone, ad_space,
          banner_url, creative_type, creative_url, sponsored_content, sponsored_url,
          cta_label, category, start_date, end_date, status, approval_status,
          target_device, advertiser_user_id, payment_id, quoted_amount)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
               'pending', 'pending', $15, $16, $17, $18)
       RETURNING *`,
      [
        data.title,
        data.advertiser_name,
        data.advertiser_email || null,
        data.advertiser_phone,
        data.ad_space,
        data.banner_url || null,
        data.creative_type,
        data.creative_url || null,
        data.sponsored_content || null,
        data.sponsored_url || null,
        data.cta_label || null,
        data.category || null,
        data.start_date,
        data.end_date,
        data.target_device,
        data.advertiser_user_id,
        paymentResult.rows[0].id,
        amount,
      ],
    );
    return { campaign: campaignResult.rows[0], payment_id: paymentResult.rows[0].id, amount };
  });
}

export async function listAdvertiserCampaigns(userId) {
  // Expiry is applied by adCampaigns.service (every 30s), not on each read.
  const { rows } = await query(
    `SELECT campaigns.*, payments.status AS payment_status,
            spaces.label AS placement_label, spaces.daily_price
     FROM ad_campaigns campaigns
     LEFT JOIN payment_transactions payments ON payments.id = campaigns.payment_id
     JOIN ad_spaces spaces ON spaces.placement_key = campaigns.ad_space
     WHERE campaigns.advertiser_user_id = $1
     ORDER BY campaigns.created_at DESC`,
    [userId],
  );
  return rows;
}

export async function updateAdvertiserCampaign(id, userId, status) {
  return withTransaction(async (client) => {
    const current = await client.query(
      `SELECT campaigns.*, payments.status AS payment_status,
              campaigns.end_date < CURRENT_DATE AS expired
       FROM ad_campaigns campaigns
       LEFT JOIN payment_transactions payments ON payments.id = campaigns.payment_id
       WHERE campaigns.id = $1 AND campaigns.advertiser_user_id = $2
       FOR UPDATE OF campaigns`,
      [id, userId],
    );
    const campaign = current.rows[0];
    if (!campaign) return null;
    if (status === "active") {
      if (campaign.approval_status !== "approved" || (campaign.payment_id && campaign.payment_status !== "success")) {
        throw Object.assign(new Error("Campaign must be approved and paid before it can be resumed"), { status: 409 });
      }
      if (campaign.expired) {
        throw Object.assign(new Error("An expired campaign cannot be resumed"), { status: 409 });
      }
      await lockPlacement(client, campaign.ad_space);
      await assertNoOverlap(client, campaign.ad_space, campaign.start_date, campaign.end_date, id);
    }
    const result = await client.query(
      `UPDATE ad_campaigns SET status = $3
       WHERE id = $1 AND advertiser_user_id = $2 RETURNING *`,
      [id, userId, status],
    );
    return result.rows[0] || null;
  });
}

export async function getOwnedPayment(campaignId, userId) {
  return withTransaction(async (client) => {
    const link = await client.query(
      "SELECT payment_id FROM ad_campaigns WHERE id = $1 AND advertiser_user_id = $2",
      [campaignId, userId],
    );
    if (!link.rows[0]?.payment_id) return null;
    const paymentResult = await client.query(
      "SELECT * FROM payment_transactions WHERE id = $1 FOR UPDATE",
      [link.rows[0].payment_id],
    );
    const payment = paymentResult.rows[0];
    if (!payment) return null;
    const campaignResult = await client.query(
      `SELECT id, payment_id, ad_space, start_date, status, approval_status, end_date,
              end_date < CURRENT_DATE AS expired
       FROM ad_campaigns
       WHERE id = $1 AND advertiser_user_id = $2
       FOR UPDATE`,
      [campaignId, userId],
    );
    const campaign = campaignResult.rows[0];
    if (!campaign) return null;
    if (campaign.payment_id !== payment.id) {
      throw Object.assign(new Error("Campaign payment changed; reload and try again"), { status: 409 });
    }
    if (campaign.expired || ["rejected", "expired"].includes(campaign.status) || campaign.approval_status === "rejected") {
      throw Object.assign(new Error("This campaign is no longer payable"), { status: 409 });
    }
    if (payment.status === "failed" && ["pending", "inactive"].includes(campaign.status)) {
      await lockPlacement(client, campaign.ad_space);
      await assertNoOverlap(
        client,
        campaign.ad_space,
        campaign.start_date,
        campaign.end_date,
        campaign.id,
      );
      const retry = await client.query(
        `INSERT INTO payment_transactions
           (payment_ref, customer_name, customer_email, purpose, amount, currency, gateway, status, invoice_number, notes)
         VALUES ($1, $2, $3, 'advertising', $4, $5, $6, 'pending', $7, $8)
         RETURNING *`,
        [
          `AD-${randomUUID()}`,
          payment.customer_name,
          payment.customer_email,
          payment.amount,
          payment.currency,
          payment.gateway,
          `INV-${randomUUID()}`,
          payment.notes,
        ],
      );
      await client.query(
        `UPDATE ad_campaigns SET payment_id = $2, status = 'pending'
         WHERE id = $1 RETURNING id`,
        [campaign.id, retry.rows[0].id],
      );
      return retry.rows[0];
    }
    if (payment.status === "pending" && campaign.status === "inactive") {
      // The booking was released as abandoned; re-check the slot before
      // letting the advertiser pay for it again.
      await lockPlacement(client, campaign.ad_space);
      await assertNoOverlap(client, campaign.ad_space, campaign.start_date, campaign.end_date, campaign.id);
      await client.query("UPDATE ad_campaigns SET status = 'pending' WHERE id = $1", [campaign.id]);
    }
    return payment;
  });
}

export async function listPublicPlacements() {
  const { rows } = await query(
    `SELECT placement_key, label, width_px, height_px, responsive, daily_price, cooldown_hours, exclusive_booking
     FROM ad_spaces WHERE is_active = TRUE ORDER BY label`,
  );
  return rows;
}

export async function listPlacementSettings() {
  const { rows } = await query("SELECT * FROM ad_spaces ORDER BY label");
  return rows;
}

export async function updatePlacement(placement, data) {
  const { rows } = await query(
    `UPDATE ad_spaces SET daily_price = $2, cooldown_hours = $3, is_active = $4
     WHERE placement_key = $1 RETURNING *`,
    [placement, data.daily_price, data.cooldown_hours, data.is_active],
  );
  return rows[0] || null;
}

export async function listAdvertisers() {
  const { rows } = await query(
    `SELECT users.id, users.full_name, users.email, users.phone, users.is_active,
            users.created_at, COUNT(campaigns.id)::int AS campaign_count
     FROM users
     JOIN ad_campaigns campaigns ON campaigns.advertiser_user_id = users.id
     WHERE users.account_type = 'business'
     GROUP BY users.id
     ORDER BY users.created_at DESC, users.id`,
  );
  return rows;
}

export async function updateAdvertiserStatus(id, isActive) {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE users SET is_active = $2
       WHERE id = $1 AND account_type = 'business'
         AND EXISTS (SELECT 1 FROM ad_campaigns WHERE advertiser_user_id = users.id)
       RETURNING id, full_name, email, phone, is_active, created_at`,
      [id, isActive],
    );
    if (!rows[0]) return null;
    if (!isActive) {
      await client.query(
        `UPDATE ad_campaigns SET status = 'inactive'
         WHERE advertiser_user_id = $1 AND status = 'active'`,
        [id],
      );
    }
    return rows[0];
  });
}

export async function serveAd(placement, pagePath, device, category, visitorKey = null) {
  return withTransaction(async (client) => {
    // Server-side cooldown for interruptive formats: never serve a popup or
    // interstitial to the same browser within the placement's cooldown window.
    // The browser localStorage check is only a UX shortcut; this is authoritative.
    if (["popup_ad", "full_screen_interstitial"].includes(placement) && visitorKey) {
      const cooldown = await client.query(
        `SELECT EXISTS (
           SELECT 1
           FROM ad_events events
           JOIN ad_spaces spaces ON spaces.placement_key = events.placement_key
           WHERE events.placement_key = $1
             AND events.event_type = 'impression'
             AND events.visitor_key = $2
             AND events.created_at > now() - (spaces.cooldown_hours * interval '1 hour')
         ) AS cooling`,
        [placement, visitorKey],
      );
      if (cooldown.rows[0].cooling) return null;
    }
    const result = await client.query(
      `SELECT id, title, ad_space, banner_url, creative_type, creative_url,
              sponsored_content, sponsored_url, cta_label, category
       FROM ad_campaigns
       WHERE ad_space = $1 AND status = 'active' AND approval_status = 'approved'
         AND start_date <= CURRENT_DATE AND end_date >= CURRENT_DATE
         AND ($2::text IS NULL OR target_device = 'all' OR target_device = $2)
         AND (ad_space <> 'category_sponsorship' OR category IS NULL OR category = $3)
         AND (sponsored_url IS NULL OR lower(sponsored_url) LIKE 'https://%' OR lower(sponsored_url) LIKE 'tel:%')
         AND (creative_type = 'html5' AND creative_url IS NOT NULL
           OR creative_type IN ('image', 'gif') AND banner_url IS NOT NULL
           OR ad_space IN ('native_in_feed', 'sponsored_business_article', 'featured_business_ad')
              AND sponsored_content IS NOT NULL)
         AND (payment_id IS NULL OR EXISTS (
           SELECT 1 FROM payment_transactions
           WHERE payment_transactions.id = ad_campaigns.payment_id
             AND payment_transactions.status = 'success'
         ))
       ORDER BY impressions ASC, random()
       LIMIT 1`,
      [placement, device || null, category || null],
    );
    const ad = result.rows[0];
    if (!ad) return null;
    await client.query(
      `INSERT INTO ad_events (campaign_id, event_type, placement_key, page_path, visitor_key)
       VALUES ($1, 'impression', $2, $3, $4)`,
      [ad.id, placement, pagePath, visitorKey],
    );
    await client.query("UPDATE ad_campaigns SET impressions = impressions + 1 WHERE id = $1", [ad.id]);
    ad.click_url = `/api/v1/ads/click/${ad.id}`;
    return ad;
  });
}

export async function recordClick(id, pagePath, visitorKey = null) {
  return withTransaction(async (client) => {
    const result = await client.query(
      `SELECT id, ad_space, sponsored_url FROM ad_campaigns
       WHERE id = $1 AND status = 'active' AND approval_status = 'approved'
         AND start_date <= CURRENT_DATE AND end_date >= CURRENT_DATE
         AND sponsored_url IS NOT NULL
         AND (lower(sponsored_url) LIKE 'https://%' OR lower(sponsored_url) LIKE 'tel:%')
         AND (payment_id IS NULL OR EXISTS (
           SELECT 1 FROM payment_transactions
           WHERE payment_transactions.id = ad_campaigns.payment_id
             AND payment_transactions.status = 'success'
         ))`,
      [id],
    );
    const ad = result.rows[0];
    if (!ad) return null;
    // Count a browser's repeated clicks on the same campaign once per window so
    // reloads or scripted clicking cannot inflate the advertiser's report.
    if (visitorKey) {
      const repeat = await client.query(
        `SELECT 1 FROM ad_events
         WHERE campaign_id = $1 AND event_type = 'click' AND visitor_key = $2
           AND created_at > now() - interval '30 minutes'
         LIMIT 1`,
        [ad.id, visitorKey],
      );
      if (repeat.rows[0]) return ad.sponsored_url;
    }
    await client.query(
      `INSERT INTO ad_events (campaign_id, event_type, placement_key, page_path, visitor_key)
       VALUES ($1, 'click', $2, $3, $4)`,
      [ad.id, ad.ad_space, pagePath, visitorKey],
    );
    await client.query("UPDATE ad_campaigns SET clicks = clicks + 1 WHERE id = $1", [ad.id]);
    return ad.sponsored_url;
  });
}

export async function getCampaignReport() {
  const { rows } = await query(
    `SELECT campaigns.id, campaigns.title, campaigns.advertiser_name, campaigns.ad_space,
            campaigns.start_date, campaigns.end_date, campaigns.status,
            COUNT(events.id) FILTER (WHERE events.event_type = 'impression')::int AS impressions,
            COUNT(events.id) FILTER (WHERE events.event_type = 'click')::int AS clicks,
            COALESCE(ROUND(
              100.0 * COUNT(events.id) FILTER (WHERE events.event_type = 'click')
              / NULLIF(COUNT(events.id) FILTER (WHERE events.event_type = 'impression'), 0), 2
            ), 0) AS ctr
     FROM ad_campaigns campaigns
     LEFT JOIN ad_events events ON events.campaign_id = campaigns.id
     GROUP BY campaigns.id
     ORDER BY campaigns.created_at DESC`,
  );
  return rows;
}

export async function getAdvertiserCampaignReport(userId) {
  const { rows } = await query(
    `SELECT campaigns.title, campaigns.ad_space, campaigns.start_date, campaigns.end_date,
            campaigns.status, campaigns.approval_status, payments.status AS payment_status,
            COUNT(events.id) FILTER (WHERE events.event_type = 'impression')::int AS impressions,
            COUNT(events.id) FILTER (WHERE events.event_type = 'click')::int AS clicks,
            COALESCE(ROUND(
              100.0 * COUNT(events.id) FILTER (WHERE events.event_type = 'click')
              / NULLIF(COUNT(events.id) FILTER (WHERE events.event_type = 'impression'), 0), 2
            ), 0) AS ctr
     FROM ad_campaigns campaigns
     LEFT JOIN payment_transactions payments ON payments.id = campaigns.payment_id
     LEFT JOIN ad_events events ON events.campaign_id = campaigns.id
     WHERE campaigns.advertiser_user_id = $1
     GROUP BY campaigns.id, payments.status
     ORDER BY campaigns.created_at DESC`,
    [userId],
  );
  return rows;
}
