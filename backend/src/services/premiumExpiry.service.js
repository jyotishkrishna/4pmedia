import * as premiumExpiryRepo from "../db/premiumExpiry.repo.js";
import { isEmailConfigured, sendEmail } from "./email.service.js";

const reminderLabels = {
  "30_day": "३० दिन",
  "7_day": "७ दिन",
  "1_day": "२४ घण्टा",
  expired: "अवधि समाप्त",
};

function formattedDate(value) {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Asia/Kathmandu" })
    .format(new Date(value));
}

function reminderEmail(notification) {
  const expiry = formattedDate(notification.expires_at);
  const expired = notification.notification_type === "expired";
  return {
    to: notification.recipient_email,
    subject: expired
      ? `4P Business Directory premium period expired: ${notification.business_name}`
      : `4P Business Directory renewal reminder: ${notification.business_name}`,
    text: [
      `Namaste ${notification.recipient_name},`,
      "",
      expired
        ? `The Premium Business Directory period for ${notification.business_name} expired on ${expiry}.`
        : `The Premium Business Directory period for ${notification.business_name} will expire within ${reminderLabels[notification.notification_type]} (${expiry}).`,
      expired
        ? "The listing's featured placement and premium-only profile benefits have been removed. If approved, it remains visible as a free listing."
        : "To keep your listing featured and retain its premium benefits, contact 4P Media & Research Center to arrange renewal before expiry.",
      "",
      "4P Media & Research Center",
      "Email: 4pmedia74@gmail.com",
      "Phone: +977 985 100 1890",
    ].join("\n"),
  };
}

export async function updatePremiumDirectoryLifecycle() {
  const lifecycle = await premiumExpiryRepo.applyPremiumExpiryLifecycle();
  if (!isEmailConfigured()) {
    return { ...lifecycle, emailsSent: 0, emailDeliveryConfigured: false };
  }

  const queue = await premiumExpiryRepo.claimPremiumExpiryEmails();
  let emailsSent = 0;
  for (const notification of queue) {
    try {
      await sendEmail(reminderEmail(notification));
      await premiumExpiryRepo.markPremiumExpiryEmailSent(notification.id);
      emailsSent++;
    } catch (error) {
      await premiumExpiryRepo.markPremiumExpiryEmailFailed(notification.id, error.message || "Email delivery failed");
      console.error("[4p-backend] Premium expiry reminder email failed.", {
        notificationId: notification.id,
        error,
      });
    }
  }
  return { ...lifecycle, emailsSent, emailDeliveryConfigured: true };
}
