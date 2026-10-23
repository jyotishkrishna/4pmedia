// backend/src/controllers/auth.controller.js
import { hashPassword, verifyPassword } from "../services/password.service.js";
import { signAccessToken, generateRefreshToken, hashRefreshToken } from "../services/token.service.js";
import * as usersRepo from "../db/users.repo.js";
import * as sessionsRepo from "../db/sessions.repo.js";
import { notifyStaff } from "../services/notifications.service.js";
import { recordLogin } from "../services/activityLog.service.js";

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

async function issueSession(res, user, req) {
  const roles = user.account_type === "staff" ? await usersRepo.getRolesForUser(user.id) : [];
  const accessToken = signAccessToken({ ...user, roles });
  const { token: refreshToken, tokenHash, expiresAt } = generateRefreshToken();
  await sessionsRepo.createSession({
    userId: user.id,
    refreshTokenHash: tokenHash,
    expiresAt,
    userAgent: req.headers["user-agent"],
    ipAddress: req.ip,
  });
  res.cookie("refreshToken", refreshToken, {
    httpOnly: true,
    secure: true,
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
    const { email, password } = req.body;
    const user = email ? await usersRepo.findByEmail(email) : null;
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      await recordLogin(req, { userId: user?.id || null, email: email || null, status: "failed", failureReason: !user ? "Unknown email" : "Invalid password" });
      return res.status(401).json({ error: "Invalid email or password" });
    }
    if (!user.is_active) {
      await recordLogin(req, { userId: user.id, email, status: "failed", failureReason: "Account deactivated" });
      return res.status(403).json({ error: "Account is deactivated" });
    }
    await recordLogin(req, { userId: user.id, email, status: "success" });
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

    // Rotate: revoke the used refresh token, issue a new one.
    await sessionsRepo.revoke(session.id);
    const issued = await issueSession(res, user, req);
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
