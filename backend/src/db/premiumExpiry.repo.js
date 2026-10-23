import { query, withTransaction } from "../config/db.js";

export async function applyPremiumExpiryLifecycle() {
  return withTransaction(async (client) => {
    const reminders = await client.query(
      `WITH due_reminders AS (
         SELECT listings.id AS listing_id,
                (
                  SELECT payments.subscription_id
                  FROM payment_transactions payments
                  WHERE payments.directory_listing_id = listings.id
                    AND payments.subscription_id IS NOT NULL
                    AND payments.status = 'success'
                  ORDER BY payments.created_at DESC
                  LIMIT 1
                ) AS subscription_id,
                listings.premium_expires_at AS expires_at,
                listings.email AS recipient_email,
                listings.business_name AS recipient_name,
                reminder.notification_type
         FROM directory_listings listings
         CROSS JOIN (VALUES
           ('30_day'::text, 30, 7),
           ('7_day'::text, 7, 1),
           ('1_day'::text, 1, 0)
         ) AS reminder(notification_type, days_before, next_threshold)
         WHERE listings.is_premium_listing = TRUE
           AND listings.premium_expires_at > now()
           AND listings.premium_expires_at <= now() + make_interval(days => reminder.days_before)
           AND listings.premium_expires_at > now() + make_interval(days => reminder.next_threshold)
       ), expired_listings AS (
         SELECT listings.id AS listing_id,
                (
                  SELECT payments.subscription_id
                  FROM payment_transactions payments
                  WHERE payments.directory_listing_id = listings.id
                    AND payments.subscription_id IS NOT NULL
                    AND payments.status = 'success'
                  ORDER BY payments.created_at DESC
                  LIMIT 1
                ) AS subscription_id,
                listings.premium_expires_at AS expires_at,
                listings.email AS recipient_email,
                listings.business_name AS recipient_name,
                'expired'::text AS notification_type
         FROM directory_listings listings
         WHERE listings.is_premium_listing = TRUE
           AND listings.premium_expires_at <= now()
       ), notifications AS (
         SELECT * FROM due_reminders
         UNION ALL
         SELECT * FROM expired_listings
       )
       INSERT INTO premium_expiry_notifications
         (listing_id, subscription_id, notification_type, expires_at,
          recipient_email, recipient_name, email_status, email_error)
       SELECT listing_id, subscription_id, notification_type, expires_at,
              recipient_email, recipient_name,
              CASE WHEN recipient_email IS NULL THEN 'unavailable' ELSE 'pending' END,
              CASE WHEN recipient_email IS NULL THEN 'No advertiser email address is available' ELSE NULL END
       FROM notifications
       ON CONFLICT (listing_id, notification_type, expires_at) DO NOTHING`,
    );
    const cancelled = await client.query(
      `UPDATE premium_expiry_notifications notifications
       SET email_status = 'cancelled',
           email_error = 'Premium expiry changed before this reminder was sent'
       WHERE notifications.notification_type <> 'expired'
         AND notifications.email_status IN ('pending', 'failed')
         AND NOT EXISTS (
           SELECT 1 FROM directory_listings listings
           WHERE listings.id = notifications.listing_id
             AND listings.is_premium_listing = TRUE
             AND listings.premium_expires_at = notifications.expires_at
         )`,
    );
    const subscriptions = await client.query(
      `UPDATE premium_subscriptions
       SET status = 'expired'
       WHERE status = 'active' AND expires_at <= now()`,
    );
    const listings = await client.query(
      `UPDATE directory_listings
       SET is_premium_listing = FALSE,
           is_featured = FALSE,
           premium_expires_at = NULL
       WHERE is_premium_listing = TRUE
         AND premium_expires_at <= now()
       RETURNING id`,
    );
    return {
      remindersCreated: reminders.rowCount,
      staleRemindersCancelled: cancelled.rowCount,
      subscriptionsExpired: subscriptions.rowCount,
      listingsDowngraded: listings.rowCount,
    };
  });
}

export async function claimPremiumExpiryEmails(limit = 20) {
  return withTransaction(async (client) => {
    const result = await client.query(
      `WITH selected AS (
         SELECT notifications.id
         FROM premium_expiry_notifications notifications
         WHERE (
             notifications.email_status IN ('pending', 'failed')
             OR (notifications.email_status = 'sending'
               AND notifications.updated_at < now() - interval '10 minutes')
           )
           AND notifications.recipient_email IS NOT NULL
           AND notifications.email_attempts < 5
           AND notifications.next_attempt_at <= now()
           AND (
             notifications.notification_type = 'expired'
             OR EXISTS (
               SELECT 1 FROM directory_listings listings
               WHERE listings.id = notifications.listing_id
                 AND listings.is_premium_listing = TRUE
                 AND listings.premium_expires_at = notifications.expires_at
             )
           )
         ORDER BY notifications.created_at, notifications.id
         FOR UPDATE SKIP LOCKED
         LIMIT $1
       )
       UPDATE premium_expiry_notifications notifications
       SET email_status = 'sending',
           email_attempts = email_attempts + 1,
           email_error = NULL
       FROM selected
       WHERE notifications.id = selected.id
       RETURNING notifications.*`,
      [limit],
    );
    return result.rows;
  });
}

export async function markPremiumExpiryEmailSent(id) {
  await query(
    `UPDATE premium_expiry_notifications
     SET email_status = 'sent', email_sent_at = now(), email_error = NULL
     WHERE id = $1 AND email_status = 'sending'`,
    [id],
  );
}

export async function markPremiumExpiryEmailFailed(id, errorMessage) {
  await query(
    `UPDATE premium_expiry_notifications
     SET email_status = 'failed',
         email_error = $2,
         next_attempt_at = now() + make_interval(mins => LEAST(360, power(2::numeric, email_attempts)::int))
     WHERE id = $1 AND email_status = 'sending'`,
    [id, errorMessage.slice(0, 1000)],
  );
}

export async function listPremiumExpiryNotifications(limit = 100) {
  const { rows } = await query(
    `SELECT notifications.id, notifications.listing_id, notifications.notification_type,
            notifications.expires_at, notifications.recipient_email, notifications.recipient_name,
            notifications.email_status, notifications.email_attempts, notifications.email_error,
            notifications.email_sent_at, notifications.created_at, listings.business_name
     FROM premium_expiry_notifications notifications
     JOIN directory_listings listings ON listings.id = notifications.listing_id
     ORDER BY notifications.created_at DESC, notifications.id DESC
     LIMIT $1`,
    [limit],
  );
  return rows;
}
