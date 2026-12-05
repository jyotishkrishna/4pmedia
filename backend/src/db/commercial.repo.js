import { query, withTransaction } from "../config/db.js";
import { premiumDirectoryFee } from "../config/env.js";
import { assertNoOverlap, hasOverlappingBooking } from "./ads.repo.js";

const listTables = Object.freeze({
  payments: {
    table: "payment_transactions",
    select: `id, payment_ref, transaction_type, customer_name, customer_email,
             purpose, subscription_id, amount, currency, gateway, gateway_reference,
             directory_listing_id,
             (SELECT business_name FROM directory_listings
              WHERE id = payment_transactions.directory_listing_id) AS directory_business_name,
             status, invoice_number, refund_of, notes, created_at, updated_at`,
    filterColumn: "status",
    extraFilter: "transaction_type",
  },
  subscriptions: {
    table: "premium_subscriptions",
    filterColumn: "status",
  },
  ads: {
    table: "ad_campaigns",
    select: `ad_campaigns.*,
             (SELECT status FROM payment_transactions
              WHERE payment_transactions.id = ad_campaigns.payment_id) AS payment_status`,
    filterColumn: "status",
  },
});

export async function listRecords(type, { status, transaction_type, page, limit }) {
  const config = listTables[type];
  if (!config) throw Object.assign(new Error("Unknown record type"), { status: 404 });
  // Expiry is applied by the background jobs (adCampaigns.service every 30s,
  // premiumExpiry.service every 60s); listing pages no longer issue table-wide
  // UPDATEs on every read.
  const filters = [];
  const values = [];
  if (status) {
    values.push(status);
    filters.push(`${config.filterColumn} = $${values.length}`);
  }
  if (transaction_type && config.extraFilter) {
    values.push(transaction_type);
    filters.push(`${config.extraFilter} = $${values.length}`);
  }
  const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const pageValues = [...values, limit, (page - 1) * limit];
  const [count, result] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total FROM ${config.table} ${where}`, values),
    query(
      `SELECT ${config.select || "*"} FROM ${config.table} ${where}
       ORDER BY created_at DESC, id DESC
       LIMIT $${pageValues.length - 1} OFFSET $${pageValues.length}`,
      pageValues,
    ),
  ]);
  return {
    items: result.rows,
    pagination: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) },
  };
}

export async function createPayment(data) {
  return withTransaction(async (client) => {
    const columns = Object.keys(data);
    const values = columns.map((key) => data[key] ?? null);
    const placeholders = columns.map((_, index) => `$${index + 1}`);
    const { rows } = await client.query(
      `INSERT INTO payment_transactions (${columns.join(", ")})
       VALUES (${placeholders.join(", ")}) RETURNING *`,
      values,
    );
    // A payment recorded directly as successful must have the same effect as
    // confirming a pending one; otherwise the subscription stays unpaid.
    if (rows[0].status === "success") await activateSubscription(client, rows[0]);
    return rows[0];
  });
}

function toCents(value) {
  return Math.round(Number(value) * 100);
}

export async function findPayment(id, executor = { query }) {
  const result = await executor.query("SELECT * FROM payment_transactions WHERE id = $1", [id]);
  return result.rows[0] || null;
}

export async function findPaymentByRef(paymentRef, executor = { query }) {
  const result = await executor.query(
    "SELECT * FROM payment_transactions WHERE payment_ref = $1",
    [paymentRef],
  );
  return result.rows[0] || null;
}

/**
 * Public, non-personal payment status for the payment-result page: no names,
 * emails, gateway payloads or internal IDs. `purpose` is "directory" for
 * premium directory listings, "ad" for advertising, else the stored purpose.
 */
export async function findPublicPaymentStatus(paymentRef, executor = { query }) {
  const result = await executor.query(
    `SELECT p.payment_ref, p.status, p.amount::float8 AS amount, p.currency,
            CASE
              WHEN p.directory_listing_id IS NOT NULL THEN 'directory'
              WHEN p.purpose = 'advertising'
                OR EXISTS (SELECT 1 FROM ad_campaigns WHERE ad_campaigns.payment_id = p.id) THEN 'ad'
              ELSE p.purpose
            END AS purpose
     FROM payment_transactions p
     WHERE p.payment_ref = $1`,
    [paymentRef],
  );
  const row = result.rows[0];
  return row ? { payment_ref: row.payment_ref, status: row.status, amount: row.amount, currency: row.currency || "NPR", purpose: row.purpose } : null;
}

export async function findPaymentByGatewayReference(gatewayReference, executor = { query }) {
  const result = await executor.query(
    "SELECT * FROM payment_transactions WHERE gateway_reference = $1",
    [gatewayReference],
  );
  return result.rows[0] || null;
}

async function activateSubscription(client, payment) {
  if (!payment.subscription_id) return;
  const { rows } = await client.query(
    `SELECT renewal_period, duration_months,
            (status = 'active' AND expires_at > now()) AS currently_active
     FROM premium_subscriptions WHERE id = $1 FOR UPDATE`,
    [payment.subscription_id],
  );
  if (!rows[0]) return;
  const months = rows[0].duration_months || {
    monthly: 1,
    quarterly: 3,
    yearly: 12,
  }[rows[0].renewal_period] || null;
  // A further payment against a subscription that is still running extends it
  // from its current expiry instead of silently shortening the paid period.
  if (payment.transaction_type === "renewal" || rows[0].currently_active) {
    await client.query(
      `UPDATE premium_subscriptions
       SET status = 'active',
           starts_at = COALESCE(starts_at, now()),
           expires_at = CASE WHEN $2::int IS NULL THEN expires_at
             ELSE GREATEST(COALESCE(expires_at, now()), now()) + ($2::int * interval '1 month') END
       WHERE id = $1`,
      [payment.subscription_id, months],
    );
  } else {
    await client.query(
      `UPDATE premium_subscriptions
       SET status = 'active',
           starts_at = COALESCE(starts_at, now()),
           expires_at = CASE WHEN $2::int IS NULL THEN expires_at
             ELSE now() + ($2::int * interval '1 month') END
       WHERE id = $1`,
      [payment.subscription_id, months],
    );
  }
  const listingResult = await client.query(
    `UPDATE directory_listings listings
     SET is_premium_listing = TRUE,
         premium_expires_at = subscriptions.expires_at,
         is_featured = (listings.status = 'published')
     FROM premium_subscriptions subscriptions
     WHERE subscriptions.id = $1
       AND listings.id = (
         SELECT directory_listing_id
         FROM payment_transactions
         WHERE subscription_id = $1 AND directory_listing_id IS NOT NULL
         ORDER BY created_at
         LIMIT 1
       )
     RETURNING listings.id`,
    [payment.subscription_id],
  );
  if (listingResult.rows[0]) {
    await client.query(
      `UPDATE premium_expiry_notifications
       SET email_status = 'cancelled',
           email_error = 'Premium period renewed before this reminder was sent'
       WHERE listing_id = $1
         AND email_status IN ('pending', 'failed')
         AND expires_at <> (
           SELECT premium_expires_at FROM directory_listings WHERE id = $1
         )`,
      [listingResult.rows[0].id],
    );
  }
}

async function activateAdCampaign(client, paymentId, { paymentJustSettled = false } = {}) {
  const campaignResult = await client.query(
    `SELECT id, ad_space, start_date, end_date, status, end_date < CURRENT_DATE AS ended
     FROM ad_campaigns WHERE payment_id = $1 FOR UPDATE`,
    [paymentId],
  );
  const campaign = campaignResult.rows[0];
  if (!campaign) return;
  // A booking released as abandoned (status 'inactive') while the advertiser
  // was still at the gateway must be reclaimed once the money arrives, or the
  // advertiser pays for a campaign that never runs.
  const reclaim = paymentJustSettled && campaign.status === "inactive" && !campaign.ended;
  if (!reclaim && !["pending", "active"].includes(campaign.status)) return;
  await client.query(
    "SELECT placement_key FROM ad_spaces WHERE placement_key = $1 FOR UPDATE",
    [campaign.ad_space],
  );
  if (await hasOverlappingBooking(client, campaign.ad_space, campaign.start_date, campaign.end_date, campaign.id)) {
    return;
  }
  if (reclaim) {
    await client.query("UPDATE ad_campaigns SET status = 'pending' WHERE id = $1", [campaign.id]);
  }
  await client.query(
    `UPDATE ad_campaigns
     SET status = CASE
       WHEN start_date <= CURRENT_DATE AND end_date >= CURRENT_DATE THEN 'active'
       ELSE 'pending'
     END
     WHERE payment_id = $1 AND approval_status = 'approved'
       AND status IN ('pending', 'active')`,
    [paymentId],
  );
}

export async function updatePayment(id, patch) {
  return withTransaction(async (client) => {
    const current = await findPayment(id, client);
    if (!current) return null;
    if (current.status === "refunded" && patch.status && patch.status !== "refunded") {
      throw Object.assign(new Error("Refunded payments cannot be reopened"), { status: 409 });
    }
    if (current.status === "success" && patch.status && patch.status !== "success") {
      throw Object.assign(new Error("Successful payments cannot be changed to a non-success status"), { status: 409 });
    }
    if (current.transaction_type === "refund" && patch.status === "success") {
      throw Object.assign(new Error("A manual refund record cannot confirm a gateway refund"), { status: 409 });
    }
    if (current.directory_listing_id && current.status !== "success" && patch.status === "success"
      && (!Number.isFinite(Number(patch.amount)) || Number(patch.amount) <= 0)) {
      throw Object.assign(new Error("Enter the verified wallet payment amount before confirming this premium listing payment"), { status: 400 });
    }
    // A premium listing payment may only be confirmed when it covers the full fee.
    const premiumFee = premiumDirectoryFee();
    if (current.directory_listing_id && current.status !== "success" && patch.status === "success"
      && premiumFee > 0 && toCents(patch.amount ?? current.amount) < toCents(premiumFee)) {
      throw Object.assign(
        new Error(`The verified amount is less than the premium listing fee (NPR ${premiumFee}). Confirm only a full payment.`),
        { status: 400 },
      );
    }
    if (patch.amount !== undefined && ["success", "refunded"].includes(current.status)
      && toCents(patch.amount) !== toCents(current.amount)) {
      throw Object.assign(new Error("The amount of a settled payment cannot be changed; record a refund instead"), { status: 409 });
    }
    const entries = Object.entries(patch);
    if (!entries.length) return current;
    const assignments = entries.map(([key], index) => `${key} = $${index + 1}`);
    const values = entries.map(([, value]) => value ?? null);
    values.push(id);
    const result = await client.query(
      `UPDATE payment_transactions SET ${assignments.join(", ")}
       WHERE id = $${values.length}
       RETURNING id, payment_ref, transaction_type, customer_name, customer_email,
                 purpose, subscription_id, amount, currency, gateway, gateway_reference,
                  directory_listing_id, status, invoice_number, refund_of, notes, created_at, updated_at`,
      values,
    );
    const updated = result.rows[0];
    if (current.status !== "success" && updated.status === "success") {
      await activateSubscription(client, updated);
      await activateAdCampaign(client, updated.id, { paymentJustSettled: true });
    }
    return updated;
  });
}

export async function setGatewayCheckout(id, gatewayReference) {
  const { rows } = await query(
    `UPDATE payment_transactions
     SET gateway_reference = $2
     WHERE id = $1 AND status = 'pending'
     RETURNING *`,
    [id, gatewayReference],
  );
  return rows[0] || null;
}

export async function settleGatewayPayment(id, status, gatewayReference, gatewayResponse) {
  return withTransaction(async (client) => {
    const current = await findPayment(id, client);
    if (!current) return null;
    if (current.status !== "pending") return current;
    const result = await client.query(
      `UPDATE payment_transactions
       SET status = $2,
           gateway_reference = COALESCE($3, gateway_reference),
           gateway_response = $4
       WHERE id = $1 AND status = 'pending'
       RETURNING *`,
      [id, status, gatewayReference || null, JSON.stringify(gatewayResponse)],
    );
    const updated = result.rows[0] || current;
    if (current.status !== "success" && updated.status === "success") {
      await activateSubscription(client, updated);
      await activateAdCampaign(client, updated.id, { paymentJustSettled: true });
    }
    return updated;
  });
}

export async function createRefund(id, { payment_ref, amount, notes }) {
  return withTransaction(async (client) => {
    const originalResult = await client.query(
      "SELECT * FROM payment_transactions WHERE id = $1 FOR UPDATE",
      [id],
    );
    const original = originalResult.rows[0];
    if (!original) return null;
    if (original.status !== "success" || original.transaction_type === "refund") {
      throw Object.assign(new Error("Only successful payments can be refunded"), { status: 409 });
    }
    const refundedResult = await client.query(
      `SELECT COALESCE(SUM(amount), 0)::numeric AS refunded
       FROM payment_transactions
       WHERE refund_of = $1 AND status <> 'failed'`,
      [id],
    );
    // Compare in integer paisa: float sums such as 0.1 + 0.2 never equal 0.3.
    const refundedCents = toCents(refundedResult.rows[0].refunded) + toCents(amount);
    if (refundedCents > toCents(original.amount)) {
      throw Object.assign(new Error("Refund amount exceeds the remaining payment balance"), { status: 400 });
    }
    const refundResult = await client.query(
      `INSERT INTO payment_transactions
         (payment_ref, transaction_type, customer_name, customer_email, purpose,
          subscription_id, amount, currency, gateway, status, refund_of, notes)
       VALUES ($1, 'refund', $2, $3, $4, $5, $6, $7, $8, 'success', $9, $10)
       RETURNING *`,
      [
        payment_ref,
        original.customer_name,
        original.customer_email,
        original.purpose,
        original.subscription_id,
        amount,
        original.currency,
        original.gateway,
        id,
        notes || null,
      ],
    );
    const fullyRefunded = refundedCents === toCents(original.amount);
    if (fullyRefunded) {
      await client.query("UPDATE payment_transactions SET status = 'refunded' WHERE id = $1", [id]);
    }
    return refundResult.rows[0];
  });
}

export async function createSubscription(data) {
  const columns = Object.keys(data);
  const values = columns.map((key) => data[key] ?? null);
  const placeholders = columns.map((_, index) => `$${index + 1}`);
  const { rows } = await query(
    `INSERT INTO premium_subscriptions (${columns.join(", ")})
     VALUES (${placeholders.join(", ")}) RETURNING *`,
    values,
  );
  return rows[0];
}

export async function updateSubscription(id, patch) {
  return withTransaction(async (client) => {
    const current = await client.query(
      "SELECT * FROM premium_subscriptions WHERE id = $1 FOR UPDATE",
      [id],
    );
    if (!current.rows[0]) return null;
    const entries = Object.entries(patch);
    if (!entries.length) return current.rows[0];
    const record = { ...patch };
    const currentStatus = current.rows[0].status;
    const enteringExpired = record.status === "expired" && currentStatus !== "expired";
    // A cancelled subscription must also stop paying for premium placement.
    const enteringCancelled = record.status === "cancelled"
      && currentStatus !== "cancelled" && currentStatus !== "expired";
    // Re-activating by hand restores premium placement only while unexpired.
    const enteringActive = record.status === "active" && currentStatus !== "active";
    if (enteringExpired) record.expires_at = new Date();
    const values = Object.values(record).map((value) => value ?? null);
    const assignments = Object.keys(record).map((key, index) => `${key} = $${index + 1}`);
    values.push(id);
    const updated = await client.query(
      `UPDATE premium_subscriptions SET ${assignments.join(", ")}
       WHERE id = $${values.length} RETURNING *`,
      values,
    );

    const findListing = async () => {
      const listingResult = await client.query(
        `SELECT listings.id, listings.business_name, listings.email, listings.status
         FROM directory_listings listings
         WHERE listings.id = (
           SELECT directory_listing_id
           FROM payment_transactions
           WHERE subscription_id = $1 AND directory_listing_id IS NOT NULL
           ORDER BY created_at
           LIMIT 1
         )
         FOR UPDATE`,
        [id],
      );
      return listingResult.rows[0] || null;
    };

    if (enteringExpired || enteringCancelled) {
      const listing = await findListing();
      if (listing) {
        if (enteringExpired) {
          const expiry = updated.rows[0].expires_at || new Date();
          await client.query(
            `INSERT INTO premium_expiry_notifications
               (listing_id, subscription_id, notification_type, expires_at,
                recipient_email, recipient_name, email_status, email_error)
             VALUES ($1, $2, 'expired', $3, $4, $5,
                     CASE WHEN $4::text IS NULL THEN 'unavailable' ELSE 'pending' END,
                     CASE WHEN $4::text IS NULL THEN 'No advertiser email address is available' ELSE NULL END)
             ON CONFLICT (listing_id, notification_type, expires_at) DO NOTHING`,
            [listing.id, id, expiry, listing.email, listing.business_name],
          );
        }
        await client.query(
          `UPDATE directory_listings
           SET is_premium_listing = FALSE, is_featured = FALSE, premium_expires_at = NULL
           WHERE id = $1`,
          [listing.id],
        );
      }
    } else if (enteringActive) {
      const expiry = updated.rows[0].expires_at;
      // Tolerate an expiry computed as "now" in the same request; the daily
      // expiry sweep will downgrade the listing again once it lapses.
      if (expiry && expiry.getTime() > Date.now() - 5000) {
        const listing = await findListing();
        if (listing) {
          await client.query(
            `UPDATE directory_listings
             SET is_premium_listing = TRUE,
                 premium_expires_at = $2,
                 is_featured = CASE WHEN status = 'published' THEN TRUE ELSE is_featured END
             WHERE id = $1`,
            [listing.id, expiry],
          );
        }
      }
    }
    return updated.rows[0] || null;
  });
}

export async function renewSubscription(id, paymentData) {
  return withTransaction(async (client) => {
    const subscriptionResult = await client.query(
      "SELECT * FROM premium_subscriptions WHERE id = $1 FOR UPDATE",
      [id],
    );
    const subscription = subscriptionResult.rows[0];
    if (!subscription) return null;
    const paymentResult = await client.query(
      `INSERT INTO payment_transactions
         (payment_ref, transaction_type, customer_name, customer_email, purpose,
          subscription_id, amount, currency, gateway, status, invoice_number, notes)
       VALUES ($1, 'renewal', $2, $3, 'premium', $4, $5, $6, $7, 'success', $8, $9)
       RETURNING *`,
      [
        paymentData.payment_ref,
        subscription.customer_name,
        subscription.customer_email,
        id,
        paymentData.amount,
        paymentData.currency,
        paymentData.gateway,
        paymentData.invoice_number || null,
        paymentData.notes || null,
      ],
    );
    await activateSubscription(client, paymentResult.rows[0]);
    return { payment: paymentResult.rows[0] };
  });
}

export async function listGatewaySettings() {
  const { rows } = await query(
    `SELECT provider, environment, public_key, is_enabled, updated_at
     FROM payment_gateway_settings ORDER BY provider`,
  );
  return rows;
}

export async function updateGatewaySetting(provider, data) {
  const { rows } = await query(
    `UPDATE payment_gateway_settings
     SET environment = $2, public_key = $3, is_enabled = $4
     WHERE provider = $1
     RETURNING provider, environment, public_key, is_enabled, updated_at`,
    [provider, data.environment, data.public_key ?? null, data.is_enabled],
  );
  return rows[0] || null;
}

export async function getGatewaySetting(provider) {
  const { rows } = await query(
    "SELECT provider, environment, is_enabled FROM payment_gateway_settings WHERE provider = $1",
    [provider],
  );
  return rows[0] || null;
}

export async function listPremiumWalletQrCodes() {
  const { rows } = await query(
    `SELECT qr.payment_method, qr.file_id, files.public_url AS url, qr.updated_at
     FROM premium_wallet_qr_codes qr
     JOIN files ON files.id = qr.file_id
     ORDER BY qr.payment_method`,
  );
  return rows;
}

export async function savePremiumWalletQrCode({ paymentMethod, file, uploadedBy }) {
  return withTransaction(async (client) => {
    const uploaded = await client.query(
      `INSERT INTO files (uploaded_by, module, driver, storage_key, public_url, mime_type, size_bytes)
       VALUES ($1, 'media', $2, $3, $4, $5, $6)
       RETURNING id, public_url`,
      [uploadedBy, file.driver, file.storageKey, file.publicUrl, file.mimeType, file.sizeBytes],
    );
    const savedQr = await client.query(
      `INSERT INTO premium_wallet_qr_codes (payment_method, file_id)
       VALUES ($1, $2)
       ON CONFLICT (payment_method) DO UPDATE
         SET file_id = EXCLUDED.file_id, updated_at = now()
       RETURNING payment_method, file_id, updated_at`,
      [paymentMethod, uploaded.rows[0].id],
    );
    return { ...savedQr.rows[0], url: uploaded.rows[0].public_url };
  });
}

export async function deletePremiumWalletQrCode(paymentMethod) {
  const { rows } = await query(
    `DELETE FROM premium_wallet_qr_codes
     WHERE payment_method = $1
     RETURNING payment_method, file_id`,
    [paymentMethod],
  );
  return rows[0] || null;
}

export async function createAd(data) {
  return withTransaction(async (client) => {
    const space = await client.query(
      "SELECT placement_key, is_active FROM ad_spaces WHERE placement_key = $1 FOR UPDATE",
      [data.ad_space],
    );
    if (!space.rows[0] || !space.rows[0].is_active) {
      throw Object.assign(new Error("This ad placement is not currently available"), { status: 409 });
    }
    if (["pending", "active"].includes(data.status)) {
      await assertNoOverlap(client, data.ad_space, data.start_date, data.end_date);
    }
    const columns = Object.keys(data);
    const values = columns.map((key) => data[key] ?? null);
    const placeholders = columns.map((_, index) => `$${index + 1}`);
    const { rows } = await client.query(
      `INSERT INTO ad_campaigns (${columns.join(", ")})
       VALUES (${placeholders.join(", ")}) RETURNING *`,
      values,
    );
    return rows[0];
  });
}

export async function updateAd(id, patch) {
  return withTransaction(async (client) => {
    const existing = await client.query("SELECT * FROM ad_campaigns WHERE id = $1 FOR UPDATE", [id]);
    const current = existing.rows[0];
    if (!current) return null;
    const placement = patch.ad_space || current.ad_space;
    const space = await client.query(
      "SELECT placement_key, is_active FROM ad_spaces WHERE placement_key = $1 FOR UPDATE",
      [placement],
    );
    if (!space.rows[0]) {
      throw Object.assign(new Error("This ad placement is not currently available"), { status: 409 });
    }
    const endDate = patch.end_date || current.end_date;
    if (patch.status === "active") {
      // Compare in the database: pg returns DATE columns as local-midnight Date
      // objects, so toISOString() shifts them a day back east of UTC (Nepal).
      const ended = await client.query("SELECT $1::date < CURRENT_DATE AS ended", [endDate]);
      if (ended.rows[0].ended) {
        throw Object.assign(new Error("An expired campaign cannot be activated"), { status: 409 });
      }
    }
    if (patch.status === "active" && current.payment_id) {
      const payment = await client.query("SELECT status FROM payment_transactions WHERE id = $1", [current.payment_id]);
      if (payment.rows[0]?.status !== "success") {
        throw Object.assign(new Error("Campaign payment must be confirmed before activation"), { status: 409 });
      }
    }
    if (patch.status === "active") {
      patch = { ...patch, approval_status: "approved" };
    } else if (patch.status === "rejected") {
      patch = { ...patch, approval_status: "rejected" };
    }
    if (patch.approval_status === "rejected" && patch.status === undefined) {
      patch = { ...patch, status: "rejected" };
    }
    const nextStatus = patch.status || current.status;
    if (!space.rows[0].is_active
      && (placement !== current.ad_space || ["pending", "active"].includes(nextStatus))) {
      throw Object.assign(new Error("This ad placement is not currently available"), { status: 409 });
    }
    if (patch.status === "active" && patch.approval_status && patch.approval_status !== "approved") {
      throw Object.assign(new Error("An active campaign must be approved"), { status: 400 });
    }
    if (patch.status === "rejected" && patch.approval_status && patch.approval_status !== "rejected") {
      throw Object.assign(new Error("A rejected campaign must have rejected review status"), { status: 400 });
    }
    const startDate = patch.start_date || current.start_date;
    if (["pending", "active"].includes(nextStatus)) {
      await assertNoOverlap(client, placement, startDate, endDate, id);
    }
    const entries = Object.entries(patch);
    if (!entries.length) return current;
    const values = entries.map(([, value]) => value ?? null);
    const assignments = entries.map(([key], index) => `${key} = $${index + 1}`);
    values.push(id);
    const updated = await client.query(
      `UPDATE ad_campaigns SET ${assignments.join(", ")}
       WHERE id = $${values.length} RETURNING *`,
      values,
    );
    const item = updated.rows[0];
    if (patch.approval_status === "approved" && item.payment_id) {
      const paid = await client.query(
        "SELECT status FROM payment_transactions WHERE id = $1",
        [item.payment_id],
      );
      if (paid.rows[0]?.status === "success") await activateAdCampaign(client, item.payment_id);
      const refreshed = await client.query("SELECT * FROM ad_campaigns WHERE id = $1", [id]);
      return refreshed.rows[0];
    }
    return item;
  });
}
