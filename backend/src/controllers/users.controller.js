// backend/src/controllers/users.controller.js
import { z } from "zod";
import { hashPassword } from "../services/password.service.js";
import * as usersRepo from "../db/users.repo.js";
import { recordActivity } from "../services/activityLog.service.js";

const accountListQuerySchema = z.object({
  category: z.enum(["all", "user", "employer", "seller", "business_owner", "admin"]).default("all"),
  status: z.enum(["all", "active", "inactive"]).default("all"),
  search: z.string().trim().max(200).default(""),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const businessTypeSchema = z.object({
  businessType: z.enum(["employer", "seller", "business_owner"]),
}).strict();

const passwordSchema = z.object({
  temporaryPassword: z.string().min(12).max(72)
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72),
}).strict();

const uuidSchema = z.string().uuid();

/**
 * users.manage is normally Super Admin only, but if it is ever granted to
 * another role, that role must not be able to mint, demote, lock out or take
 * over a Super Admin. Checked against live role assignments, not token claims.
 */
async function isSuperAdmin(userId) {
  return (await usersRepo.getRolesForUser(userId)).includes("super_admin");
}

function superAdminRequired(res) {
  return res.status(403).json({ error: "Super Admin access required" });
}

export async function listUsers(req, res, next) {
  try {
    const parsed = accountListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid account filters", details: parsed.error.flatten() });
    }
    const { category, status, search, page, limit } = parsed.data;
    const result = await usersRepo.listUsers({ category, status, search, page, limit });
    res.json({
      items: result.items,
      pagination: { page, limit, total: result.total, pages: Math.ceil(result.total / limit) },
    });
  } catch (err) {
    next(err);
  }
}

export async function setAccountStatus(req, res, next) {
  try {
    const parsed = z.object({ isActive: z.boolean() }).strict().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "isActive must be a boolean" });
    }
    if (!uuidSchema.safeParse(req.params.userId).success) {
      return res.status(404).json({ error: "User not found" });
    }
    if (req.params.userId === req.user.id && !parsed.data.isActive) {
      return res.status(409).json({ error: "You cannot deactivate your own account" });
    }
    const user = await usersRepo.findById(req.params.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    if (await isSuperAdmin(user.id) && !(await isSuperAdmin(req.user.id))) {
      return superAdminRequired(res);
    }
    if (user.is_active && !parsed.data.isActive && await usersRepo.isLastActiveSuperAdmin(user.id)) {
      return res.status(409).json({ error: "Cannot deactivate the last active Super Admin" });
    }
    const updated = await usersRepo.updateAccountStatusAndRevokeSessions(user.id, parsed.data.isActive);
    if (!updated) return res.status(404).json({ error: "User not found" });
    await recordActivity(req, {
      action: parsed.data.isActive ? "account.activate" : "account.deactivate",
      entityType: "user",
      entityId: user.id,
      summary: `${parsed.data.isActive ? "Activated" : "Deactivated"} account ${user.email || user.id}`,
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function setBusinessType(req, res, next) {
  try {
    const parsed = businessTypeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid business type", details: parsed.error.flatten() });
    }
    const updated = await usersRepo.updateBusinessType(req.params.userId, parsed.data.businessType);
    if (!updated) return res.status(404).json({ error: "Business account not found" });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(req, res, next) {
  try {
    const parsed = passwordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Temporary password must be between 12 and 72 characters" });
    }
    if (!uuidSchema.safeParse(req.params.userId).success) {
      return res.status(404).json({ error: "User not found" });
    }
    const user = await usersRepo.findById(req.params.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    if (await isSuperAdmin(user.id) && !(await isSuperAdmin(req.user.id))) {
      return superAdminRequired(res);
    }
    const passwordHash = await hashPassword(parsed.data.temporaryPassword);
    await usersRepo.updatePasswordAndRevokeSessions(user.id, passwordHash);
    await recordActivity(req, {
      action: "account.password_reset",
      entityType: "user",
      entityId: user.id,
      summary: `Reset password for ${user.email || user.id} and revoked all sessions`,
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function inviteStaff(req, res, next) {
  try {
    const { fullName, email, roleKey, temporaryPassword } = req.body || {};
    if (!fullName || !email || !roleKey || !temporaryPassword) {
      return res.status(400).json({ error: "fullName, email, roleKey and temporaryPassword are required" });
    }
    if (typeof fullName !== "string" || typeof email !== "string"
      || typeof roleKey !== "string" || typeof temporaryPassword !== "string") {
      return res.status(400).json({ error: "fullName, email, roleKey and temporaryPassword must be strings" });
    }
    const normalizedName = String(fullName).trim();
    const normalizedEmail = String(email).trim().toLowerCase();
    if (normalizedName.length < 2 || normalizedName.length > 200) {
      return res.status(400).json({ error: "fullName must be between 2 and 200 characters" });
    }
    if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: "A valid email address is required" });
    }
    if (temporaryPassword.length < 8 || temporaryPassword.length > 72
      || Buffer.byteLength(temporaryPassword, "utf8") > 72) {
      return res.status(400).json({ error: "temporaryPassword must be between 8 and 72 characters" });
    }
    const roles = await usersRepo.listRolesWithPermissions();
    if (!roles.some((role) => role.key === roleKey)) {
      return res.status(400).json({ error: "Unknown staff role" });
    }
    if (roleKey === "super_admin" && !(await isSuperAdmin(req.user.id))) {
      return superAdminRequired(res);
    }
    if (await usersRepo.findByEmail(normalizedEmail)) {
      return res.status(409).json({ error: "A user with this email already exists" });
    }
    const passwordHash = await hashPassword(temporaryPassword);
    // Create the account and its role together so a failure cannot leave a
    // role-less staff login behind.
    let user;
    try {
      user = await usersRepo.createStaffUserWithRole({
        email: normalizedEmail,
        passwordHash,
        fullName: normalizedName,
        roleKey,
      });
    } catch (error) {
      if (error?.code === "23505") {
        return res.status(409).json({ error: "A user with this email already exists" });
      }
      throw error;
    }
    await recordActivity(req, {
      action: "staff.invite",
      entityType: "user",
      entityId: user.id,
      summary: `Invited staff ${normalizedName || normalizedEmail} with role ${roleKey}`,
    });
    res.status(201).json({ id: user.id, email: user.email, fullName: user.full_name, role: roleKey });
  } catch (err) {
    next(err);
  }
}

export async function getUserRoles(req, res, next) {
  try {
    const user = await usersRepo.findById(req.params.userId);
    if (!user || user.account_type !== "staff") return res.status(404).json({ error: "Staff user not found" });
    const roles = await usersRepo.getRolesForUser(req.params.userId);
    res.json({ userId: req.params.userId, roles });
  } catch (err) {
    next(err);
  }
}

export async function assignRole(req, res, next) {
  try {
    const { roleKey } = req.body || {};
    if (!roleKey || typeof roleKey !== "string") return res.status(400).json({ error: "roleKey is required" });
    if (!uuidSchema.safeParse(req.params.userId).success) {
      return res.status(404).json({ error: "Staff user not found" });
    }
    if (roleKey === "super_admin" && !(await isSuperAdmin(req.user.id))) {
      return superAdminRequired(res);
    }
    const [user, roles] = await Promise.all([
      usersRepo.findById(req.params.userId),
      usersRepo.listRolesWithPermissions(),
    ]);
    if (!user || user.account_type !== "staff") return res.status(404).json({ error: "Staff user not found" });
    if (!roles.some((role) => role.key === roleKey)) return res.status(400).json({ error: "Unknown staff role" });
    await usersRepo.assignRole(req.params.userId, roleKey);
    await recordActivity(req, {
      action: "role.assign",
      entityType: "user",
      entityId: req.params.userId,
      summary: `Assigned role ${roleKey}`,
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function listStaff(_req, res, next) {
  try {
    res.json({ items: await usersRepo.listStaff() });
  } catch (err) {
    next(err);
  }
}

export async function listRoles(_req, res, next) {
  try {
    res.json({ items: await usersRepo.listRolesWithPermissions() });
  } catch (err) {
    next(err);
  }
}

export async function removeRole(req, res, next) {
  try {
    const user = await usersRepo.findById(req.params.userId);
    if (!user || user.account_type !== "staff") return res.status(404).json({ error: "Staff user not found" });
    const roles = await usersRepo.getRolesForUser(req.params.userId);
    if (!roles.includes(req.params.roleKey)) return res.status(404).json({ error: "Role assignment not found" });
    if (roles.includes("super_admin") && !(await isSuperAdmin(req.user.id))) {
      return superAdminRequired(res);
    }
    if (req.params.roleKey === "super_admin" && await usersRepo.isLastActiveSuperAdmin(user.id)) {
      return res.status(409).json({ error: "Cannot remove Super Admin access from the last active Super Admin" });
    }
    if (req.params.userId === req.user.id && roles.length === 1) {
      return res.status(409).json({ error: "Cannot remove your last staff role" });
    }
    await usersRepo.removeRole(req.params.userId, req.params.roleKey);
    await recordActivity(req, {
      action: "role.remove",
      entityType: "user",
      entityId: req.params.userId,
      summary: `Removed role ${req.params.roleKey}`,
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
