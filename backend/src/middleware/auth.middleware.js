// backend/src/middleware/auth.middleware.js
import { verifyAccessToken } from "../services/token.service.js";
import { findById } from "../db/users.repo.js";

function bearerToken(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() || null : null;
}

/** Verifies the token and loads the live account; returns null when not usable. */
async function resolveUser(token) {
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return { error: "Invalid or expired token" };
  }
  if (typeof payload?.sub !== "string") return { error: "Invalid or expired token" };
  const user = await findById(payload.sub);
  if (!user || !user.is_active) return { error: "Account unavailable" };
  if ((payload.tokenVersion ?? 0) !== user.token_version) {
    return { error: "Session has been revoked" };
  }
  return {
    account: user,
    user: {
      id: user.id,
      // Account type comes from the database, not the (possibly stale) token claim.
      accountType: user.account_type,
      businessType: user.business_type || null,
      roles: payload.roles || [],
      // Used by the activity log for a readable actor name.
      fullName: user.full_name || null,
      email: user.email || null,
    },
  };
}

/**
 * Attaches req.user = { id, accountType, roles } if a valid access token is present.
 * Deactivated accounts and revoked tokens are treated as anonymous, the same as
 * authRequired would reject them.
 */
export async function authOptional(req, _res, next) {
  const token = bearerToken(req);
  if (!token) return next();
  try {
    const { user } = await resolveUser(token);
    if (user) req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/** Requires a valid access token; 401s otherwise. */
export async function authRequired(req, res, next) {
  const token = bearerToken(req);
  if (!token) return res.status(401).json({ error: "Please sign in to continue." });
  try {
    const { user, account, error } = await resolveUser(token);
    if (!user) return res.status(401).json({ error });
    req.user = user;
    // Full users row, so handlers such as /auth/me need not query it again.
    req.authAccount = account;
    next();
  } catch (err) {
    next(err);
  }
}
