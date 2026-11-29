// backend/src/controllers/auth.controller.js
import { hashPassword, verifyPassword } from "../services/password.service.js";
import { signAccessToken, generateRefreshToken, hashRefreshToken } from "../services/token.service.js";
import * as usersRepo from "../db/users.repo.js";
import * as sessionsRepo from "../db/sessions.repo.js";
import { notifyStaff } from "../services/notifications.service.js";
import { recordActivity, recordLogin } from "../services/activityLog.service.js";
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
  res.cookie("refreshToken", refreshToken, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: "strict",
    expires: expiresAt,
    path: "/api/v1/auth",
  });
  return { accessToken, user: publicUser(user, roles) };
}

export async function register(req, res, next) {
  try {
    const { accountType, fullName, email, phone, password, businessType } = req.body;
    if (email && (await usersRepo.findByEmail(email))) {
      return res.status(409).json({ error: "An account with this email already exists" });
    }
    const passwordHash = await hashPassword(password);
    const user = await usersRepo.createUser({ accountType, businessType, email, phone, passwordHash, fullName });
    const session = await issueSession(res, user, req);
    await notifyStaff({
      type: "registration",
      title: `नयाँ प्रयोगकर्ता पंजीकरण: ${fullName || email || phone}`,
      body: `Account type: ${accountType}${email ? ` · Email: ${email}` : ""}${phone ? ` · Phone: ${phone}` : ""}`,
      entityType: "user",
      entityId: user.id,
    });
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
    if (!user || !(await verifyPassword(password, user.password_hash))) {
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

export async function refresh(req, res, next) {
  try {
    const token = req.cookies?.refreshToken;
    if (!token) return res.status(401).json({ error: "No refresh token" });
    const tokenHash = hashRefreshToken(token);
    const session = await sessionsRepo.findActiveByTokenHash(tokenHash);
    if (!session) return res.status(401).json({ error: "Refresh token invalid or expired" });

    const user = await usersRepo.findById(session.user_id);
    if (!user || !user.is_active) return res.status(401).json({ error: "Account unavailable" });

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
      res.clearCookie("refreshToken", { path: "/api/v1/auth" });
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
    const token = req.cookies?.refreshToken;
    if (token) {
      const session = await sessionsRepo.findActiveByTokenHash(hashRefreshToken(token));
      if (session) await sessionsRepo.revoke(session.id);
    }
    res.clearCookie("refreshToken", { path: "/api/v1/auth" });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function me(req, res, next) {
  try {
    const user = await usersRepo.findById(req.user.id);
    if (!user) return res.status(404).json({ error: "User not found" });
    const roles = user.account_type === "staff" ? await usersRepo.getRolesForUser(user.id) : [];
    res.json(publicUser(user, roles));
  } catch (err) {
    next(err);
  }
}

export async function changePassword(req, res, next) {
  try {
    const user = await usersRepo.findById(req.user.id);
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
    res.clearCookie("refreshToken", { path: "/api/v1/auth" });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
