// backend/src/controllers/auth.controller.js
import { hashPassword, verifyPassword } from "../services/password.service.js";
import { signAccessToken, generateRefreshToken, hashRefreshToken } from "../services/token.service.js";
import * as usersRepo from "../db/users.repo.js";
import * as sessionsRepo from "../db/sessions.repo.js";
import * as passwordResetRepo from "../db/passwordReset.repo.js";
import { notifyStaff } from "../services/notifications.service.js";
import { recordActivity, recordLogin } from "../services/activityLog.service.js";
import { isEmailConfigured, sendEmail } from "../services/email.service.js";
import { generatePasswordResetToken, hashPasswordResetToken } from "../services/passwordReset.service.js";
import { env } from "../config/env.js";

function publicUser(user, roles) {
  return {
    id: user.id,
    accountType: user.account_type,
    email: user.email,
    phone: user.phone,
    fullName: user.full_name,
    avatarUrl: user.avatar_url,
    roles: roles || [],
  };
}

// Clearing a cookie only works when path/domain (and, for some browsers,
// secure/sameSite) match the attributes it was set with.
function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: "strict",
    path: "/api/v1/auth",
  };
}

function clearRefreshCookie(res) {
  res.clearCookie("refreshToken", refreshCookieOptions());
}

/** cookie-parser turns "j:{...}" cookies into objects; only a plain string is a token. */
function refreshTokenFrom(req) {
  const token = req.cookies?.refreshToken;
  return typeof token === "string" && token.length > 0 && token.length <= 512 ? token : null;
}

async function issueSession(res, user, req, refreshData = null) {
  const roles = user.account_type === "staff" ? await usersRepo.getRolesForUser(user.id) : [];
  const accessToken = signAccessToken({ ...user, roles });
  const { token: refreshToken, tokenHash, expiresAt } = refreshData || generateRefreshToken();
  if (!refreshData) {
    await sessionsRepo.createSession({
      userId: user.id,
      refreshTokenHash: tokenHash,
      expiresAt,
      userAgent: req.headers["user-agent"],
      ipAddress: req.ip,
    });
  }
  res.cookie("refreshToken", refreshToken, { ...refreshCookieOptions(), expires: expiresAt });
  return { accessToken, user: publicUser(user, roles) };
}

export async function register(req, res, next) {
  try {
    const { accountType, fullName, email, phone, password, businessType } = req.body;
    if (email && (await usersRepo.findByEmail(email))) {
      return res.status(409).json({ error: "An account with this email already exists" });
    }
    if (phone && (await usersRepo.findByPhone(phone))) {
      return res.status(409).json({ error: "An account with this phone number already exists" });
    }
    const passwordHash = await hashPassword(password);
    let user;
    try {
      user = await usersRepo.createUser({ accountType, businessType, email, phone, passwordHash, fullName });
    } catch (error) {
      // Concurrent sign-up with the same email/phone hits the UNIQUE constraint.
      if (error?.code === "23505") {
        return res.status(409).json({ error: "An account with this email or phone already exists" });
      }
      throw error;
    }
    const session = await issueSession(res, user, req);
    try {
      await notifyStaff({
        type: "registration",
        title: `नयाँ प्रयोगकर्ता पंजीकरण: ${fullName || email || phone}`,
        body: `Account type: ${accountType}${email ? ` · Email: ${email}` : ""}${phone ? ` · Phone: ${phone}` : ""}`,
        entityType: "user",
        entityId: user.id,
      });
    } catch (error) {
      // The account and session already exist; a notification failure must not
      // turn a successful sign-up into a 500.
      console.error("[auth] Registration notification failed.", error);
    }
    res.status(201).json(session);
  } catch (err) {
    next(err);
  }
}

export async function login(req, res, next) {
  try {
    const { email, phone, password } = req.body;
    const identifier = email || phone || null;
    const user = email
      ? await usersRepo.findByEmail(email)
      : phone
        ? await usersRepo.findByPhone(phone)
        : null;
    // Always run a bcrypt comparison (against a dummy hash for unknown accounts)
    // so response timing does not reveal which emails/phones are registered.
    const passwordOk = await verifyPassword(password, user?.password_hash);
    if (!user || !passwordOk) {
      await recordLogin(req, { userId: user?.id || null, email: identifier, status: "failed", failureReason: !user ? "Unknown account" : "Invalid password" });
      return res.status(401).json({ error: "Invalid credentials" });
    }
    if (!user.is_active) {
      await recordLogin(req, { userId: user.id, email: identifier, status: "failed", failureReason: "Account deactivated" });
      return res.status(403).json({ error: "Account is deactivated" });
    }
    await recordLogin(req, { userId: user.id, email: identifier, status: "success" });
    const session = await issueSession(res, user, req);
    res.json(session);
  } catch (err) {
    next(err);
  }
}

export async function requestPasswordReset(req, res, next) {
  try {
    if (!isEmailConfigured()) {
      return res.status(503).json({ error: "Password recovery is temporarily unavailable." });
    }

    res.status(202).json({
      message: "If an active account matches that email, password reset instructions will be sent.",
    });
    // Keep account lookup and SMTP latency out of the response to reduce email enumeration.
    setImmediate(() => { void deliverPasswordResetEmail(req.body.email); });
  } catch (err) {
    next(err);
  }
}

async function deliverPasswordResetEmail(email) {
  let user;
  let reset;
  try {
    user = await usersRepo.findByEmail(email);
    if (!user?.is_active || !user.password_hash) return;

    reset = generatePasswordResetToken();
    await passwordResetRepo.storePasswordResetToken({
      userId: user.id,
      tokenHash: reset.tokenHash,
      expiresAt: reset.expiresAt,
    });

    const resetUrl = new URL("/admin", env.frontendBaseUrl);
    resetUrl.hash = new URLSearchParams({ reset: reset.token }).toString();
    await sendEmail({
      to: user.email,
      subject: "Reset your 4P Media password",
      text: [
        "A password reset was requested for your 4P Media account.",
        "",
        `Use this one-time link within 30 minutes: ${resetUrl}`,
        "",
        "If you did not request this, you can ignore this email.",
      ].join("\n"),
    });
  } catch (error) {
    console.error("[auth] Password reset email delivery failed.", error);
    if (user && reset) {
      try {
        await passwordResetRepo.deletePasswordResetToken(user.id, reset.tokenHash);
      } catch (cleanupError) {
        console.error("[auth] Failed to invalidate an undelivered password reset token.", cleanupError);
      }
    }
  }
}

export async function resetPassword(req, res, next) {
  try {
    const passwordHash = await hashPassword(req.body.newPassword);
    const reset = await passwordResetRepo.redeemPasswordReset({
      tokenHash: hashPasswordResetToken(req.body.token),
      passwordHash,
    });
    if (!reset) {
      return res.status(400).json({ error: "This password reset link is invalid or expired." });
    }

    clearRefreshCookie(res);
    res.json({ message: "Password reset successfully. Please sign in with your new password." });
  } catch (err) {
    next(err);
  }
}

export async function refresh(req, res, next) {
  try {
    const token = refreshTokenFrom(req);
    if (!token) return res.status(401).json({ error: "No refresh token" });
    const tokenHash = hashRefreshToken(token);
    const session = await sessionsRepo.findActiveByTokenHash(tokenHash);
    if (!session) {
      clearRefreshCookie(res);
      return res.status(401).json({ error: "Refresh token invalid or expired" });
    }

    const user = await usersRepo.findById(session.user_id);
    if (!user || !user.is_active) {
      clearRefreshCookie(res);
      return res.status(401).json({ error: "Account unavailable" });
    }

    // Rotate atomically: only the first request presenting this token may
    // replace it; concurrent/replayed requests fail closed.
    const refreshData = generateRefreshToken();
    const rotated = await sessionsRepo.rotateSession({
      oldSessionId: session.id,
      userId: user.id,
      refreshTokenHash: refreshData.tokenHash,
      expiresAt: refreshData.expiresAt,
      userAgent: req.headers["user-agent"],
      ipAddress: req.ip,
    });
    if (!rotated) {
      clearRefreshCookie(res);
      return res.status(401).json({ error: "Refresh token already used" });
    }
    const issued = await issueSession(res, user, req, refreshData);
    res.json(issued);
  } catch (err) {
    next(err);
  }
}

export async function logout(req, res, next) {
  try {
    const token = refreshTokenFrom(req);
    if (token) {
      const session = await sessionsRepo.findActiveByTokenHash(hashRefreshToken(token));
      if (session) await sessionsRepo.revoke(session.id);
    }
    clearRefreshCookie(res);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function me(req, res, next) {
  try {
    const user = req.authAccount || await usersRepo.findById(req.user.id);
    if (!user) return res.status(404).json({ error: "User not found" });
    const isStaff = user.account_type === "staff";
    const roles = isStaff ? await usersRepo.getRolesForUser(user.id) : [];
    // Effective permission keys, so the admin UI can hide what the API would 403.
    // Super Admins hold every permission, including ones added after their role grant.
    const permissions = !isStaff ? []
      : roles.includes("super_admin")
        ? await usersRepo.listAllPermissionKeys()
        : (await usersRepo.getPermissionsForUser(user.id)).sort();
    res.json({ ...publicUser(user, roles), permissions });
  } catch (err) {
    next(err);
  }
}

export async function changePassword(req, res, next) {
  try {
    const user = req.authAccount || await usersRepo.findById(req.user.id);
    if (!user || !user.is_active) {
      return res.status(401).json({ error: "Account unavailable" });
    }
    if (!(await verifyPassword(req.body.currentPassword, user.password_hash))) {
      return res.status(400).json({ error: "Current password is incorrect" });
    }
    const passwordHash = await hashPassword(req.body.newPassword);
    const updated = await usersRepo.updatePasswordAndRevokeSessions(user.id, passwordHash);
    if (!updated) return res.status(404).json({ error: "User not found" });
    await recordActivity(req, {
      action: "account.password_changed",
      entityType: "user",
      entityId: user.id,
      summary: `Changed password for ${user.email || user.id} and revoked all sessions`,
    });
    clearRefreshCookie(res);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
