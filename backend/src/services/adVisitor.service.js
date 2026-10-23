// backend/src/services/adVisitor.service.js
// Stable per-browser visitor identifier so popup / interstitial cooldowns can
// be enforced server-side (in addition to the browser localStorage hint).
// The id is a random value carried in a first-party HTTP-only cookie; no raw
// IP address or user agent is ever stored, and the value cannot be correlated
// across sites.
import { randomBytes } from "node:crypto";

const COOKIE_NAME = "4p_vid";

export function readVisitorCookie(req) {
  const raw = req?.cookies?.[COOKIE_NAME];
  return typeof raw === "string" && /^[a-f0-9]{32}$/i.test(raw) ? raw.toLowerCase() : null;
}

export function newVisitorId() {
  return randomBytes(16).toString("hex");
}

function setVisitorCookie(res, id) {
  res.cookie(COOKIE_NAME, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: Boolean(res.req?.secure),
    maxAge: 180 * 24 * 60 * 60,
    path: "/",
  });
}

/**
 * Returns the visitor id for this browser, minting and setting a cookie on
 * first sight. Always returns a value (falls back to a random id when cookies
 * are unavailable, in which case server-side cooldowns simply do not bind).
 */
export function ensureVisitorId(req, res) {
  const existing = readVisitorCookie(req);
  if (existing) return existing;
  const id = newVisitorId();
  setVisitorCookie(res, id);
  return id;
}
