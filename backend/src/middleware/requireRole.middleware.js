// backend/src/middleware/requireRole.middleware.js
import { getPermissionsForUser, getRolesForUser } from "../db/users.repo.js";

/**
 * requirePermission('news.review') — 403s unless the authenticated staff user
 * holds a role granting that permission (see 0002_create_roles_permissions.sql).
 * Must run after authRequired.
 */
export function requirePermission(permissionKey) {
  return async function (req, res, next) {
    if (!req.user) return res.status(401).json({ error: "Authentication required" });
    if (req.user.accountType !== "staff") {
      return res.status(403).json({ error: "Staff access required" });
    }
    try {
      const permissions = await getPermissionsForUser(req.user.id);
      if (!permissions.includes(permissionKey)) {
        return res.status(403).json({ error: `Missing permission: ${permissionKey}` });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * requireAnyPermission(['ads.manage', 'ads.view']) — passes when the staff user
 * holds at least one of the listed permissions. Used to let read-only roles
 * (e.g. finance_admin with ads.view) open reporting screens while write
 * endpoints keep requiring the full manage permission.
 */
export function requireAnyPermission(permissionKeys) {
  return async function (req, res, next) {
    if (!req.user) return res.status(401).json({ error: "Authentication required" });
    if (req.user.accountType !== "staff") {
      return res.status(403).json({ error: "Staff access required" });
    }
    try {
      const permissions = await getPermissionsForUser(req.user.id);
      if (!permissionKeys.some((key) => permissions.includes(key))) {
        return res.status(403).json({ error: `Missing permission: ${permissionKeys.join(" or ")}` });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Requires a current Super Admin role assignment, rather than a token-only role claim. */
export function requireSuperAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Authentication required" });
  if (req.user.accountType !== "staff") {
    return res.status(403).json({ error: "Staff access required" });
  }
  getRolesForUser(req.user.id)
    .then((roles) => {
      if (!roles.includes("super_admin")) {
        return res.status(403).json({ error: "Super Admin access required" });
      }
      next();
    })
    .catch(next);
}

/** requireAccountType('business') — for endpoints only business accounts may use. */
export function requireAccountType(accountType) {
  return function (req, res, next) {
    if (!req.user) return res.status(401).json({ error: "Authentication required" });
    if (req.user.accountType !== accountType) {
      return res.status(403).json({ error: `${accountType} account required` });
    }
    next();
  };
}
