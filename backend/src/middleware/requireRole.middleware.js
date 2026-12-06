// backend/src/middleware/requireRole.middleware.js
import { getPermissionsForUser, getRolesForUser } from "../db/users.repo.js";

/**
 * Permission keys of the authenticated user, loaded once per request. Several
 * guards (and some controllers) ask for them; this avoids repeat queries.
 */
export function loadPermissions(req) {
  if (!req.permissionsPromise) {
    req.permissionsPromise = getPermissionsForUser(req.user.id);
    // Do not cache a failure: let a later caller retry.
    req.permissionsPromise.catch(() => { req.permissionsPromise = null; });
  }
  return req.permissionsPromise;
}

/** Sends 401/403 and returns false unless req.user is an authenticated staff account. */
export function ensureStaff(req, res) {
  if (!req.user) {
    res.status(401).json({ error: "Please sign in to continue." });
    return false;
  }
  if (req.user.accountType !== "staff") {
    res.status(403).json({ error: "This action is available to staff accounts only." });
    return false;
  }
  return true;
}

/**
 * requireAnyPermission(['ads.manage', 'ads.view']) — passes when the staff user
 * holds at least one of the listed permissions. Used to let read-only roles
 * (e.g. finance_admin with ads.view) open reporting screens while write
 * endpoints keep requiring the full manage permission.
 */
export function requireAnyPermission(permissionKeys) {
  return async function (req, res, next) {
    if (!ensureStaff(req, res)) return;
    try {
      const permissions = await loadPermissions(req);
      if (!permissionKeys.some((key) => permissions.includes(key))) {
        return res.status(403).json({ error: "You do not have permission to perform this action." });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * requirePermission('news.review') — 403s unless the authenticated staff user
 * holds a role granting that permission (see 0002_create_roles_permissions.sql).
 * Must run after authRequired.
 */
export function requirePermission(permissionKey) {
  return requireAnyPermission([permissionKey]);
}

/** Requires a current Super Admin role assignment, rather than a token-only role claim. */
export function requireSuperAdmin(req, res, next) {
  if (!ensureStaff(req, res)) return;
  getRolesForUser(req.user.id)
    .then((roles) => {
      if (!roles.includes("super_admin")) {
        return res.status(403).json({ error: "This action requires Super Admin access." });
      }
      next();
    })
    .catch(next);
}

/** requireAccountType('business') — for endpoints only business accounts may use. */
export function requireAccountType(accountType) {
  return function (req, res, next) {
    if (!req.user) return res.status(401).json({ error: "Please sign in to continue." });
    if (req.user.accountType !== accountType) {
      return res.status(403).json({ error: `${accountType} account required` });
    }
    next();
  };
}
