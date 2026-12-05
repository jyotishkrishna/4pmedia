import { z } from "zod";
import * as notificationsRepo from "../db/notifications.repo.js";
import { getPermissionsForUser } from "../db/users.repo.js";

const markReadSchema = z.object({ id: z.string().uuid() }).strict();
const listSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

// Notifications are staff-wide records (registrations with contact details,
// payments, enquiries). Public and business accounts must never read or
// acknowledge them.
function rejectNonStaff(req, res) {
  if (req.user?.accountType === "staff") return false;
  res.status(403).json({ error: "Staff access required" });
  return true;
}

export async function list(req, res, next) {
  if (rejectNonStaff(req, res)) return;
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Invalid page or limit" });
  try {
    const permissions = await getPermissionsForUser(req.user.id);
    res.json(await notificationsRepo.listNotifications(permissions, parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function markRead(req, res, next) {
  if (rejectNonStaff(req, res)) return;
  const parsed = markReadSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid notification ID" });
  try {
    const permissions = await getPermissionsForUser(req.user.id);
    const notification = await notificationsRepo.markRead(permissions, parsed.data.id);
    if (!notification) return res.status(404).json({ error: "Notification not found" });
    res.json({ item: notification });
  } catch (error) {
    next(error);
  }
}

export async function markAllRead(req, res, next) {
  if (rejectNonStaff(req, res)) return;
  try {
    const permissions = await getPermissionsForUser(req.user.id);
    const updated = await notificationsRepo.markAllRead(permissions);
    res.json({ updated });
  } catch (error) {
    next(error);
  }
}
