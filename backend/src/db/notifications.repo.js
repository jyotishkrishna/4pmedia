import { query } from "../config/db.js";

export async function createNotification({
  type,
  title,
  body = null,
  entityType = null,
  entityId = null,
  referenceCode = null,
  permission = null,
}) {
  const result = await query(
    `INSERT INTO notifications (type, title, body, entity_type, entity_id, reference_code, permission)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [type, title, body, entityType, entityId, referenceCode, permission],
  );
  return result.rows[0];
}

export async function listNotifications(permissionKeys, { limit = 30 } = {}) {
  const result = await query(
    `SELECT id, type, title, body, entity_type, entity_id, reference_code, permission, read_at, created_at
     FROM notifications
     WHERE permission IS NULL OR permission = ANY($1::text[])
     ORDER BY created_at DESC
     LIMIT $2`,
    [permissionKeys, limit],
  );
  const unread = await query(
    `SELECT COUNT(*)::int AS total
     FROM notifications
     WHERE read_at IS NULL AND (permission IS NULL OR permission = ANY($1::text[]))`,
    [permissionKeys],
  );
  return { items: result.rows, unread: unread.rows[0].total };
}

export async function markRead(permissionKeys, id) {
  const result = await query(
    `UPDATE notifications SET read_at = now()
     WHERE id = $1
       AND read_at IS NULL
       AND (permission IS NULL OR permission = ANY($2::text[]))
     RETURNING id, read_at`,
    [id, permissionKeys],
  );
  return result.rows[0] || null;
}

export async function markAllRead(permissionKeys) {
  const result = await query(
    `UPDATE notifications SET read_at = now()
     WHERE read_at IS NULL AND (permission IS NULL OR permission = ANY($1::text[]))`,
    [permissionKeys],
  );
  return result.rowCount;
}
