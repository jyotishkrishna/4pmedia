import { env } from "../config/env.js";
import * as notificationsRepo from "../db/notifications.repo.js";
import { isEmailConfigured, sendEmail } from "./email.service.js";

const typePermissions = {
  job_application: "jobs.moderate",
  buy_request: "buysell.moderate",
  business_enquiry: "leads.manage",
  contact: "leads.manage",
  research: "research.manage",
  status_change: "leads.manage",
  // Registration rows carry the new user's email/phone; limit them to user admins.
  registration: "users.manage",
  listing: "directory.moderate",
  payment: "payments.view",
  advertising: "ads.manage",
  news_pipeline: "news.review",
};

/**
 * Fire-and-forget an email so a slow/unreachable SMTP server never blocks or
 * fails a user request. The in-dashboard notification row is still awaited by
 * the callers; only delivery is detached.
 */
function queueEmail({ to, subject, text }) {
  void sendEmail({ to, subject, text }).catch((error) => {
    console.error("[4p-backend] Background email delivery failed.", { to, subject, error });
  });
}

/** Insert an in-dashboard notification for staff (+ optional queued NOTIFY_EMAIL copy). */
export async function notifyStaff({ type, title, body = null, entityType = null, entityId = null, referenceCode = null }) {
  try {
    const notification = await notificationsRepo.createNotification({
      type,
      title,
      body,
      entityType,
      entityId,
      referenceCode,
      permission: typePermissions[type] || null,
    });
    if (env.notifyEmail && isEmailConfigured()) {
      queueEmail({ to: env.notifyEmail, subject: `4P: ${title}`, text: [title, body || ""].filter(Boolean).join("\n") });
    }
    return notification;
  } catch (error) {
    console.error("[4p-backend] Staff notification failed.", error);
    return null;
  }
}

/** Queue a best-effort email to the person who submitted an application or enquiry. */
export async function notifySubmitter({ to, subject, text }) {
  if (!to || !isEmailConfigured()) return false;
  queueEmail({ to, subject, text });
  return true;
}
