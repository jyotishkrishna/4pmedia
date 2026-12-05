import { query } from "../config/db.js";

// req.ip honours the app's "trust proxy" setting, so it is the real client
// address behind the configured proxies. Reading X-Forwarded-For directly let any
// client forge the logged IP (or break the INET insert with garbage).
function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || null;
}

function clientAgent(req) {
  return req.headers?.["user-agent"]?.slice(0, 500) || null;
}

export async function recordActivity(req, {
  action,
  entityType = null,
  entityId = null,
  summary = null,
  details = null,
}) {
  try {
    const actor = req.user || null;
    await query(
      `INSERT INTO activity_log (actor_id, actor_name, action, entity_type, entity_id, summary, details, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        actor?.id || null,
        actor?.fullName || actor?.email || actor?.id || "system",
        action,
        entityType,
        entityId,
        summary,
        details ? JSON.stringify(details) : null,
        clientIp(req),
        clientAgent(req),
      ],
    );
  } catch (error) {
    console.error("[activity-log] Failed to record activity.", error);
  }
}

export async function recordLogin(req, { userId, email, status, failureReason = null }) {
  try {
    await query(
      `INSERT INTO login_history (user_id, email, status, failure_reason, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, email, status, failureReason, clientIp(req), clientAgent(req)],
    );
  } catch (error) {
    console.error("[login-history] Failed to record login.", error);
  }
}

function paginated(rows, total, page, limit) {
  return {
    items: rows,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

export async function listActivity({ page = 1, limit = 50, action, actorId }) {
  const filters = [];
  const values = [];
  if (action) {
    values.push(action);
    filters.push(`action = $${values.length}`);
  }
  if (actorId) {
    values.push(actorId);
    filters.push(`actor_id = $${values.length}`);
  }
  const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const count = await query(`SELECT COUNT(*)::int AS total FROM activity_log ${where}`, values);
  values.push(limit, (page - 1) * limit);
  const result = await query(
    `SELECT id, actor_id, actor_name, action, entity_type, entity_id, summary, details,
            host(ip_address) AS ip_address, user_agent, created_at
     FROM activity_log ${where}
     ORDER BY created_at DESC, id DESC
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return paginated(result.rows, count.rows[0].total, page, limit);
}

export async function listLoginHistory({ page = 1, limit = 50, status }) {
  const filters = [];
  const values = [];
  if (status) {
    values.push(status);
    filters.push(`l.status = $${values.length}`);
  }
  const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const count = await query(
    `SELECT COUNT(*)::int AS total FROM login_history l ${where}`,
    values,
  );
  values.push(limit, (page - 1) * limit);
  const result = await query(
    `SELECT l.id, l.user_id, l.email, u.full_name, l.status, l.failure_reason,
            host(l.ip_address) AS ip_address, l.user_agent, l.created_at
     FROM login_history l
     LEFT JOIN users u ON u.id = l.user_id
     ${where}
     ORDER BY l.created_at DESC, l.id DESC
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return paginated(result.rows, count.rows[0].total, page, limit);
}
