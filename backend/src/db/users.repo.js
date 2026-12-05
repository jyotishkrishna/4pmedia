// backend/src/db/users.repo.js
import { query, withTransaction } from "../config/db.js";

export async function findByEmail(email) {
  const { rows } = await query("SELECT * FROM users WHERE email = $1", [email]);
  return rows[0] || null;
}

export async function findByPhone(phone) {
  const { rows } = await query("SELECT * FROM users WHERE phone = $1", [phone]);
  return rows[0] || null;
}

export async function findById(id) {
  const { rows } = await query("SELECT * FROM users WHERE id = $1", [id]);
  return rows[0] || null;
}

export async function createUser({ accountType, businessType, email, phone, passwordHash, fullName }) {
  const { rows } = await query(
    `INSERT INTO users (account_type, business_type, email, phone, password_hash, full_name)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [
      accountType,
      accountType === "business" ? businessType || "business_owner" : null,
      email || null,
      phone || null,
      passwordHash || null,
      fullName,
    ]
  );
  return rows[0];
}

/** Creates a staff account and its first role atomically. */
export async function createStaffUserWithRole({ email, passwordHash, fullName, roleKey }) {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO users (account_type, email, password_hash, full_name)
       VALUES ('staff', $1, $2, $3)
       RETURNING *`,
      [email, passwordHash, fullName],
    );
    const role = await client.query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT $1, id FROM roles WHERE key = $2
       RETURNING user_id`,
      [rows[0].id, roleKey],
    );
    if (!role.rowCount) {
      throw Object.assign(new Error("Unknown staff role"), { status: 400 });
    }
    return rows[0];
  });
}

export async function listUsers({ category, status, search, page, limit }) {
  const conditions = [];
  const values = [];
  const addValue = (value) => {
    values.push(value);
    return `$${values.length}`;
  };

  if (category === "user") conditions.push("users.account_type = 'public'");
  if (category === "admin") conditions.push("users.account_type = 'staff'");
  if (["employer", "seller", "business_owner"].includes(category)) {
    conditions.push(`users.account_type = 'business' AND users.business_type = ${addValue(category)}`);
  }
  if (status !== "all") {
    conditions.push(`users.is_active = ${addValue(status === "active")}`);
  }
  if (search) {
    const searchValue = addValue(`%${search}%`);
    conditions.push(`(users.full_name ILIKE ${searchValue} OR users.email::text ILIKE ${searchValue} OR users.phone ILIKE ${searchValue})`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const limitParameter = addValue(limit);
  const offsetParameter = addValue((page - 1) * limit);
  const { rows } = await query(
    `SELECT users.id, users.account_type, users.business_type, users.email, users.phone,
            users.full_name, users.is_active, users.created_at,
            COUNT(*) OVER()::int AS total
     FROM users
     ${where}
     ORDER BY users.created_at DESC, users.id
     LIMIT ${limitParameter} OFFSET ${offsetParameter}`,
    values
  );
  return {
    items: rows.map(({ total: _total, ...user }) => user),
    total: rows.length ? rows[0].total : 0,
  };
}

export async function updateAccountStatusAndRevokeSessions(userId, isActive) {
  const { rows } = await query(
    `WITH updated AS (
       UPDATE users
       SET is_active = $2, token_version = token_version + 1
       WHERE id = $1
       RETURNING id
     ), revoked AS (
       UPDATE sessions
       SET revoked_at = now()
       WHERE user_id IN (SELECT id FROM updated) AND revoked_at IS NULL
       RETURNING id
     )
     SELECT id FROM updated`,
    [userId, isActive]
  );
  return rows.length > 0;
}

export async function updatePasswordAndRevokeSessions(userId, passwordHash) {
  const { rows } = await query(
    `WITH updated AS (
       UPDATE users
       SET password_hash = $2, token_version = token_version + 1
       WHERE id = $1
       RETURNING id
     ), revoked AS (
       UPDATE sessions
       SET revoked_at = now()
       WHERE user_id IN (SELECT id FROM updated) AND revoked_at IS NULL
       RETURNING id
     )
     SELECT id FROM updated`,
    [userId, passwordHash]
  );
  return rows.length > 0;
}

export async function updateBusinessType(userId, businessType) {
  const { rows } = await query(
    `UPDATE users
     SET business_type = $2
     WHERE id = $1 AND account_type = 'business'
     RETURNING id`,
    [userId, businessType]
  );
  return rows.length > 0;
}

export async function isLastActiveSuperAdmin(userId) {
  // True only when this user is an *active* Super Admin and no other active
  // Super Admin exists. (Counting the target itself wrongly blocked removing
  // the role from an inactive Super Admin while one active admin remained.)
  const { rows } = await query(
    `SELECT
       EXISTS (
         SELECT 1 FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
         WHERE u.id = $1 AND u.is_active = TRUE AND r.key = 'super_admin'
       ) AS is_active_super_admin,
       (
         SELECT COUNT(DISTINCT u.id)::int FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
         WHERE u.is_active = TRUE AND r.key = 'super_admin' AND u.id <> $1
       ) AS other_active_super_admin_count`,
    [userId]
  );
  return rows[0].is_active_super_admin && rows[0].other_active_super_admin_count === 0;
}

/** Roles (keys) assigned to a staff user, e.g. ['editor', 'research_editor']. */
export async function getRolesForUser(userId) {
  const { rows } = await query(
    `SELECT r.key FROM roles r
     JOIN user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = $1`,
    [userId]
  );
  return rows.map((r) => r.key);
}

export async function listStaff() {
  const { rows } = await query(
    `SELECT users.id, users.email, users.full_name, users.is_active, users.created_at,
            COALESCE(array_agg(roles.key ORDER BY roles.key)
              FILTER (WHERE roles.key IS NOT NULL), ARRAY[]::varchar[]) AS roles
     FROM users
     LEFT JOIN user_roles ON user_roles.user_id = users.id
     LEFT JOIN roles ON roles.id = user_roles.role_id
     WHERE users.account_type = 'staff'
     GROUP BY users.id
     ORDER BY users.created_at DESC, users.id`,
  );
  return rows;
}

export async function listRolesWithPermissions() {
  const { rows } = await query(
    `SELECT roles.key, roles.label, roles.description,
            COALESCE(array_agg(permissions.key ORDER BY permissions.key)
              FILTER (WHERE permissions.key IS NOT NULL), ARRAY[]::varchar[]) AS permissions
     FROM roles
     LEFT JOIN role_permissions ON role_permissions.role_id = roles.id
     LEFT JOIN permissions ON permissions.id = role_permissions.permission_id
     GROUP BY roles.id ORDER BY roles.label`,
  );
  return rows;
}

/** Permission keys a staff user has, via their roles. */
export async function getPermissionsForUser(userId) {
  const { rows } = await query(
    `SELECT DISTINCT p.key FROM permissions p
     JOIN role_permissions rp ON rp.permission_id = p.id
     JOIN user_roles ur ON ur.role_id = rp.role_id
     WHERE ur.user_id = $1`,
    [userId]
  );
  return rows.map((r) => r.key);
}

/** Every permission key that exists (Super Admins effectively hold all of them). */
export async function listAllPermissionKeys() {
  const { rows } = await query("SELECT key FROM permissions ORDER BY key");
  return rows.map((r) => r.key);
}

export async function assignRole(userId, roleKey) {
  const { rows } = await query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, roles.id
     FROM roles
     JOIN users ON users.id = $1 AND users.account_type = 'staff'
     WHERE roles.key = $2
     ON CONFLICT DO NOTHING
     RETURNING user_id`,
    [userId, roleKey]
  );
  return rows.length > 0;
}

export async function removeRole(userId, roleKey) {
  const { rows } = await query(
    `DELETE FROM user_roles
     USING roles
     WHERE user_roles.user_id = $1
       AND user_roles.role_id = roles.id
       AND roles.key = $2
     RETURNING user_roles.user_id`,
    [userId, roleKey],
  );
  return rows.length > 0;
}
