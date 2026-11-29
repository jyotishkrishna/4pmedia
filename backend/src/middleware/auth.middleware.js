// backend/src/middleware/auth.middleware.js
import { verifyAccessToken } from "../services/token.service.js";
import { findById } from "../db/users.repo.js";

/** Attaches req.user = { id, accountType, roles } if a valid access token is present. */
export function authOptional(req, _res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return next();
  try {
    const payload = verifyAccessToken(token);
    req.user = {
      id: payload.sub,
      accountType: payload.accountType,
      businessType: payload.businessType || payload.business_type || null,
      roles: payload.roles || [],
    };
  } catch {
    // Invalid/expired token on an optional route — treat as anonymous rather than erroring.
  }
  next();
}

/** Requires a valid access token; 401s otherwise. */
export async function authRequired(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Authentication required" });
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
  try {
    const user = await findById(payload.sub);
    if (!user || !user.is_active) {
      return res.status(401).json({ error: "Account unavailable" });
    }
    if ((payload.tokenVersion ?? 0) !== user.token_version) {
      return res.status(401).json({ error: "Session has been revoked" });
    }
    req.user = {
      id: payload.sub,
      accountType: payload.accountType,
      businessType: user.business_type || null,
      roles: payload.roles || [],
    };
    next();
  } catch (err) {
    next(err);
  }
}
