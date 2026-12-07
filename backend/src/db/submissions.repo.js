import { createHash, randomBytes } from "node:crypto";
import { query, withTransaction } from "../config/db.js";
import { referencePrefixes, submissionTypes } from "../validators/submission.validators.js";

const SUBMISSION_TABLES = Object.freeze({
  research: "research_requests",
  contact: "contact_messages",
  newsletter: "newsletter_subscribers",
  job_application: "job_applications",
  buy_request: "buy_requests",
  business_enquiry: "directory_enquiries",
});

const ASSIGNABLE_TYPES = Object.freeze(["contact", "job_application", "buy_request", "business_enquiry"]);

// Newsletter double opt-in (0038). Recipients = subscribed AND confirmed.
export const NEWSLETTER_STATUS_FILTERS = Object.freeze({
  active: "newsletter_subscribers.is_subscribed = TRUE AND newsletter_subscribers.confirmed_at IS NOT NULL",
  pending: "newsletter_subscribers.is_subscribed = TRUE AND newsletter_subscribers.confirmed_at IS NULL",
  unsubscribed: "newsletter_subscribers.is_subscribed = FALSE",
});
// Explicit columns: the confirmation token hash never leaves the database.
const NEWSLETTER_SELECT = `newsletter_subscribers.id, newsletter_subscribers.name, newsletter_subscribers.email,
  newsletter_subscribers.is_subscribed, newsletter_subscribers.subscribed_at,
  newsletter_subscribers.unsubscribed_at, newsletter_subscribers.confirmed_at,
  newsletter_subscribers.created_at, newsletter_subscribers.updated_at,
  CASE WHEN NOT newsletter_subscribers.is_subscribed THEN 'unsubscribed'
       WHEN newsletter_subscribers.confirmed_at IS NULL THEN 'pending'
       ELSE 'active' END AS subscription_status`;
export const NEWSLETTER_CONFIRMATION_TTL_HOURS = 48;

function withoutNewsletterSecrets(row) {
  if (!row) return row;
  const { confirmation_token_hash: _hash, confirmation_expires_at: _expires, ...rest } = row;
  return rest;
}

export function hashNewsletterToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

/**
 * Start (or restart) a double opt-in. Returns { token } for a new, pending or
 * previously unsubscribed address, or { alreadyConfirmed: true } when the
 * address is already an active confirmed subscriber (left untouched). Only the
 * token's SHA-256 hash is stored.
 */
export async function requestNewsletterSubscription({ name, email }, { db = { query } } = {}) {
  const token = randomBytes(32).toString("base64url");
  const result = await db.query(
    `INSERT INTO newsletter_subscribers
       (name, email, is_subscribed, confirmed_at, confirmation_token_hash, confirmation_expires_at)
     VALUES ($1, $2, TRUE, NULL, $3, now() + make_interval(hours => $4::int))
     ON CONFLICT (email) DO UPDATE
       SET name = COALESCE(EXCLUDED.name, newsletter_subscribers.name),
           is_subscribed = TRUE,
           unsubscribed_at = NULL,
           confirmed_at = NULL,
           confirmation_token_hash = EXCLUDED.confirmation_token_hash,
           confirmation_expires_at = EXCLUDED.confirmation_expires_at
       WHERE NOT (newsletter_subscribers.is_subscribed AND newsletter_subscribers.confirmed_at IS NOT NULL)
     RETURNING id`,
    [name || null, email, hashNewsletterToken(token), NEWSLETTER_CONFIRMATION_TTL_HOURS],
  );
  if (!result.rows[0]) return { alreadyConfirmed: true };
  return { id: result.rows[0].id, token };
}

/** Confirm a pending subscription by its raw token; null for unknown/expired tokens. */
export async function confirmNewsletterSubscription(token, { db = { query } } = {}) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(token)) return null;
  const result = await db.query(
    `UPDATE newsletter_subscribers
     SET confirmed_at = now(), is_subscribed = TRUE, subscribed_at = now(), unsubscribed_at = NULL,
         confirmation_token_hash = NULL, confirmation_expires_at = NULL
     WHERE confirmation_token_hash = $1 AND confirmation_expires_at > now()
       AND is_subscribed = TRUE AND confirmed_at IS NULL
     RETURNING id`,
    [hashNewsletterToken(token)],
  );
  return result.rows[0] || null;
}

export function generateReferenceCode(type) {
  const prefix = referencePrefixes[type];
  if (!prefix) throw Object.assign(new Error("Unknown submission type"), { status: 404 });
  return `${prefix}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export function buildSubmissionListQuery(type, { status, page, limit }) {
  submissionType(type);
  if (type === "jobs" || type === "marketplace") {
    throw Object.assign(new Error("Use the content repository for content submissions"), { status: 400 });
  }
  const table = SUBMISSION_TABLES[type];
  const join = ASSIGNABLE_TYPES.includes(type)
    ? ` LEFT JOIN users ON users.id = ${table}.assigned_staff_id`
    : "";
  const titleJoin = type === "business_enquiry"
    ? " LEFT JOIN directory_listings ON directory_listings.id = directory_enquiries.listing_id"
    : "";
  const select = `${table}.*`
    + (ASSIGNABLE_TYPES.includes(type) ? ", users.full_name AS assigned_staff_name" : "")
    + (type === "business_enquiry" ? ", directory_listings.business_name AS listing_name" : "");
  const values = [];
  let where = "";
  if (type === "newsletter") {
    // Only confirmed (double opt-in) addresses are "active" recipients.
    if (status) {
      if (!NEWSLETTER_STATUS_FILTERS[status]) {
        throw Object.assign(new Error("Newsletter status must be active, pending or unsubscribed"), { status: 400 });
      }
      where = `WHERE ${NEWSLETTER_STATUS_FILTERS[status]}`;
    }
  } else if (status) {
    values.push(status);
    where = `WHERE ${table}.status = $${values.length}`;
  }
  const selectColumns = type === "newsletter" ? NEWSLETTER_SELECT : select;
  const count = {
    text: `SELECT COUNT(*)::int AS total FROM ${table} ${where}`,
    values: values.slice(),
  };
  values.push(limit, (page - 1) * limit);
  const items = {
    text: `SELECT ${selectColumns}
           FROM ${table}${join}${titleJoin} ${where}
           ORDER BY ${table}.created_at DESC, ${table}.id DESC
           LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  };
  return { count, items };
}

export function submissionType(type) {
  const config = submissionTypes[type];
  if (!config) throw Object.assign(new Error("Unknown submission type"), { status: 404 });
  return config;
}

export async function createSubmission(type, payload) {
  if (type === "jobs" || type === "marketplace") {
    throw new Error("Job and marketplace submissions must use the content repository");
  }
  const table = SUBMISSION_TABLES[type];
  if (!table) throw Object.assign(new Error("Unknown submission type"), { status: 404 });

  if (type === "newsletter") {
    // Always double opt-in; see requestNewsletterSubscription.
    return requestNewsletterSubscription(payload);
  }

  const record = referencePrefixes[type] && !payload.reference_code
    ? { reference_code: generateReferenceCode(type), ...payload }
    : { ...payload };

  const columns = Object.keys(record);
  const values = columns.map((column) => record[column] ?? null);
  const placeholders = columns.map((_, index) => `$${index + 1}`);
  const insert = () => query(
    `INSERT INTO ${table} (${columns.join(", ")})
     VALUES (${placeholders.join(", ")}) RETURNING id, status, created_at, reference_code`,
    values,
  );
  try {
    const result = await insert();
    return result.rows[0];
  } catch (error) {
    // Rare reference-code collision — retry with a fresh code a few times.
    if (error.code !== "23505" || !record.reference_code || payload.reference_code) throw error;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      record.reference_code = generateReferenceCode(type);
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

export async function listSubmissions(type, { status, page, limit }) {
  submissionType(type);
  if (type === "jobs" || type === "marketplace") {
    const { listContent } = await import("./content.repo.js");
    return listContent(type, { status, page, limit });
  }
  const statements = buildSubmissionListQuery(type, { status, page, limit });
  const [count, result] = await Promise.all([
    query(statements.count.text, statements.count.values),
    query(statements.items.text, statements.items.values),
  ]);
  return {
    items: result.rows,
    pagination: {
      page,
      limit,
      total: count.rows[0].total,
      pages: Math.ceil(count.rows[0].total / limit),
    },
  };
}

export async function updateSubmission(type, id, payload, { db = { query } } = {}) {
  if (type === "jobs" || type === "marketplace") {
    const { updateContent } = await import("./content.repo.js");
    return updateContent(type, id, payload);
  }
  const table = SUBMISSION_TABLES[type];
  if (!table) throw Object.assign(new Error("Unknown submission type"), { status: 404 });
  if (ASSIGNABLE_TYPES.includes(type) && payload.assigned_staff_id) {
    const assignee = await db.query(
      "SELECT id FROM users WHERE id = $1 AND account_type = 'staff' AND is_active = TRUE",
      [payload.assigned_staff_id],
    );
    if (!assignee.rows[0]) {
      throw Object.assign(new Error("Assignee must be an active staff account"), { status: 400 });
    }
  }
  if (Object.keys(payload).length === 0) {
    const result = await db.query(`SELECT * FROM ${table} WHERE id = $1`, [id]);
    return type === "newsletter" ? withoutNewsletterSecrets(result.rows[0]) || null : result.rows[0] || null;
  }
  const record = { ...payload };
  if (type === "newsletter" && Object.hasOwn(record, "is_subscribed")) {
    record.unsubscribed_at = record.is_subscribed ? null : new Date();
    if (!record.is_subscribed) {
      record.confirmation_token_hash = null;
      record.confirmation_expires_at = null;
    }
  }
  const values = Object.values(record);
  const assignments = Object.keys(record).map((column, index) => `${column} = $${index + 1}`);
  values.push(id);
  const result = await db.query(
    `UPDATE ${table} SET ${assignments.join(", ")}
     WHERE id = $${values.length} RETURNING *`,
    values,
  );
  return type === "newsletter" ? withoutNewsletterSecrets(result.rows[0]) || null : result.rows[0] || null;
}

export async function deleteSubmission(type, id) {
  if (type === "jobs" || type === "marketplace") {
    const { deleteContent } = await import("./content.repo.js");
    return deleteContent(type, id);
  }
  const table = SUBMISSION_TABLES[type];
  if (!table) throw Object.assign(new Error("Unknown submission type"), { status: 404 });
  const fileColumn = type === "contact" ? "attachment_file_id"
    : type === "job_application" ? "cv_file_id"
      : null;
  if (!fileColumn) {
    const result = await query(`DELETE FROM ${table} WHERE id = $1 RETURNING id`, [id]);
    return result.rows[0] || null;
  }

  // Return the private file keys so the controller can remove the bytes after
  // the database transaction commits.
  return withTransaction(async (client) => {
    const files = await client.query(
      `SELECT f.id, f.storage_key
       FROM ${table} s
       JOIN files f ON f.id = s.${fileColumn}
       WHERE s.id = $1
       FOR UPDATE OF s`,
      [id],
    );
    const result = await client.query(`DELETE FROM ${table} WHERE id = $1 RETURNING id`, [id]);
    if (!result.rows[0]) return null;
    if (files.rows.length) {
      await client.query("DELETE FROM files WHERE id = ANY($1)", [files.rows.map((file) => file.id)]);
    }
    return { ...result.rows[0], files: files.rows };
  });
}
