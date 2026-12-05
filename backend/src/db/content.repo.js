import { randomBytes } from "node:crypto";
import { query } from "../config/db.js";
import { premiumDirectoryFee } from "../config/env.js";
import { contentTypes } from "../validators/content.validators.js";

/** Public reference for business listings: LST-XXXXXXXX (see 0026). */
export function generateDirectoryReferenceCode() {
  return `LST-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export function contentType(type) {
  const config = contentTypes[type];
  if (!config) throw Object.assign(new Error("Unknown content type"), { status: 404 });
  return config;
}

export async function listContent(type, { status, page, limit }) {
  const config = contentType(type);
  const values = [];
  const conditions = [];
  if (config.discriminator) {
    values.push(config.discriminator);
    conditions.push(`${config.table}.content_type = $${values.length}`);
  }
  if (status) {
    values.push(status);
    // Qualified: the directory LATERAL join also exposes a "status" column, so a
    // bare reference is ambiguous and made ?status= filters on directory fail.
    conditions.push(`${config.table}.status = $${values.length}`);
  }
  values.push(limit, (page - 1) * limit);
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const table = config.table;
  const directoryPaymentFields = type === "directory"
    ? `, latest_payment.status AS payment_status,
         latest_payment.amount AS payment_amount,
         latest_payment.gateway AS payment_gateway,
         latest_payment.gateway_reference AS payment_reference,
         latest_payment.payment_ref`
    : "";
  const directoryJoin = type === "directory"
    ? `LEFT JOIN LATERAL (
         SELECT status, amount, gateway, gateway_reference, payment_ref
         FROM payment_transactions
         WHERE directory_listing_id = directory_listings.id
         ORDER BY created_at DESC
         LIMIT 1
       ) latest_payment ON TRUE`
    : "";
  // Count and page are independent, so run them concurrently.
  const [count, rows] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total FROM ${table} ${where}`, values.slice(0, conditions.length)),
    query(
      `SELECT ${table}.*${directoryPaymentFields}
       FROM ${table} ${directoryJoin} ${where} ORDER BY ${table}.created_at DESC, ${table}.id DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    ),
  ]);
  return {
    items: rows.rows,
    pagination: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) },
  };
}

export async function findContent(type, id) {
  const config = contentType(type);
  const values = [id];
  let discriminator = "";
  if (config.discriminator) {
    values.push(config.discriminator);
    discriminator = " AND content_type = $2";
  }
  const result = await query(
    `SELECT * FROM ${config.table} WHERE id = $1${discriminator}`,
    values,
  );
  return result.rows[0] || null;
}

export async function createContent(type, payload, { submissionConsent = false } = {}) {
  const config = contentType(type);
  const record = { ...payload, status: payload.status || "pending" };
  if (config.discriminator) record.content_type = config.discriminator;
  if (type === "jobs" || type === "marketplace" || type === "directory") {
    record.submission_consent = submissionConsent;
  }
  if (type === "directory" && !record.reference_code) {
    record.reference_code = generateDirectoryReferenceCode();
  }
  if (record.status === "published") record.published_at = new Date();
  const columns = Object.keys(record);
  const values = columns.map((column) => record[column] ?? null);
  const placeholders = columns.map((_, index) => `$${index + 1}`);
  const insert = () => query(
    `INSERT INTO ${config.table} (${columns.join(", ")})
     VALUES (${placeholders.join(", ")}) RETURNING *`,
    values,
  );
  try {
    const result = await insert();
    return result.rows[0];
  } catch (error) {
    // Rare reference-code collision on directory listings — retry with a fresh code.
    if (error.code !== "23505" || type !== "directory" || payload.reference_code) throw error;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      record.reference_code = generateDirectoryReferenceCode();
      values[columns.indexOf("reference_code")] = record.reference_code;
      try {
        const result = await insert();
        return result.rows[0];
      } catch (retryError) {
        if (retryError.code !== "23505") throw retryError;
      }
    }
    throw error;
  }
}

export async function updateContent(type, id, payload) {
  const config = contentType(type);
  const record = { ...payload };
  let isPremiumDirectory = false;
  let premiumExpiry = null;
  if (type === "directory" && record.status === "published") {
    const eligibility = await query(
      `SELECT is_premium_listing,
              EXISTS (
                SELECT 1 FROM payment_transactions
                WHERE directory_listing_id = directory_listings.id
                  AND status = 'success' AND amount > 0
                  AND amount >= $2
              ) AS payment_verified,
              (SELECT premium_subscriptions.expires_at
               FROM payment_transactions
               JOIN premium_subscriptions ON premium_subscriptions.id = payment_transactions.subscription_id
               WHERE payment_transactions.directory_listing_id = directory_listings.id
                 AND payment_transactions.status = 'success' AND payment_transactions.amount > 0
                 AND payment_transactions.amount >= $2
               ORDER BY payment_transactions.created_at DESC
               LIMIT 1) AS premium_expires_at
       FROM directory_listings WHERE id = $1`,
      // A premium listing is approved only after a payment covering the full fee.
      [id, premiumDirectoryFee()],
    );
    if (!eligibility.rows[0]) return null;
    isPremiumDirectory = eligibility.rows[0].is_premium_listing;
    if (isPremiumDirectory && !eligibility.rows[0].payment_verified) {
      throw Object.assign(new Error("Premium listing cannot be approved until the office verifies its wallet payment"), { status: 409 });
    }
    if (isPremiumDirectory) {
      premiumExpiry = eligibility.rows[0].premium_expires_at;
      record.is_featured = true;
      record.premium_expires_at = premiumExpiry;
    }
  }
  if (Object.keys(record).length === 0) {
    return findContent(type, id);
  }
  const columns = Object.keys(record);
  const values = columns.map((column) => record[column] ?? null);
  const assignments = columns.map((column, index) => `${column} = $${index + 1}`);
  // Re-saving an already-published item (the admin edit form always sends
  // status) must keep its original publication time instead of bumping it to
  // the top of every "latest" list. The CASE reads the row's pre-update values.
  if (record.status === "published" && !Object.hasOwn(record, "published_at")) {
    assignments.push(
      "published_at = CASE WHEN status = 'published' AND published_at IS NOT NULL THEN published_at ELSE now() END",
    );
  }
  values.push(id);
  let condition = `id = $${values.length}`;
  if (config.discriminator) {
    values.push(config.discriminator);
    condition += ` AND content_type = $${values.length}`;
  }
  const result = await query(
    `UPDATE ${config.table} SET ${assignments.join(", ")}
     WHERE ${condition} RETURNING *`,
    values,
  );
  return result.rows[0] || null;
}

export async function deleteContent(type, id) {
  const config = contentType(type);
  const values = [id];
  let discriminator = "";
  if (config.discriminator) {
    values.push(config.discriminator);
    discriminator = " AND content_type = $2";
  }
  const result = await query(
    `DELETE FROM ${config.table} WHERE id = $1${discriminator} RETURNING id`,
    values,
  );
  return result.rows[0] || null;
}

export function buildDeleteNewsQuery(ids) {
  return {
    text: `DELETE FROM articles
           WHERE content_type = 'news' AND id = ANY($1::uuid[])
           RETURNING id, title, image_url, video_url`,
    values: [ids],
  };
}

export async function deleteNewsByIds(ids) {
  const statement = buildDeleteNewsQuery(ids);
  const result = await query(statement.text, statement.values);
  return result.rows;
}

export function buildBulkNewsStatusQuery(ids, status) {
  return {
    text: `UPDATE articles
           SET status = $2,
               published_at = CASE
                 WHEN $2 = 'published'
                   THEN CASE WHEN status = 'published' AND published_at IS NOT NULL THEN published_at ELSE now() END
                 ELSE published_at
               END
           WHERE content_type = 'news' AND id = ANY($1::uuid[])
           RETURNING id, title, status`,
    values: [ids, status],
  };
}

export async function updateNewsStatusByIds(ids, status) {
  const statement = buildBulkNewsStatusQuery(ids, status);
  const result = await query(statement.text, statement.values);
  return result.rows;
}
