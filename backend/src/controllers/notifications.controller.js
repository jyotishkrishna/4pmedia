import { z } from "zod";
import * as notificationsRepo from "../db/notifications.repo.js";
import { getPermissionsForUser } from "../db/users.repo.js";

const markReadSchema = z.object({ id: z.string().uuid() }).strict();

async function permissionKeys(user) {
  if (user.accountType !== "staff") return [];
  return getPermissionsForUser(user.id);
}

export async function list(req, res, next) {
  try {
    const permissions = await permissionKeys(req.user);
    res.json(await notificationsRepo.listNotifications(permissions));
  } catch (error) {
    next(error);
  }
}

export async function markRead(req, res, next) {
  const parsed = markReadSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid notification ID" });
  try {
    const permissions = await permissionKeys(req.user);
    const notification = await notificationsRepo.markRead(permissions, parsed.data.id);
    if (!notification) return res.status(404).json({ error: "Notification not found" });
    res.json({ item: notification });
  } catch (error) {
    next(error);
  }
}

export async function markAllRead(req, res, next) {
  try {
    const permissions = await permissionKeys(req.user);
    const updated = await notificationsRepo.markAllRead(permissions);
    res.json({ updated });
  } catch (error) {
    next(error);
  }
}
