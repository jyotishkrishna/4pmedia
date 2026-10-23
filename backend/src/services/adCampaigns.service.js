import { query } from "../config/db.js";

export async function updateAdCampaignStatuses() {
  const expired = await query(
    `UPDATE ad_campaigns SET status = 'expired'
     WHERE status IN ('active', 'pending') AND end_date < CURRENT_DATE`,
  );
  const abandoned = await query(
    `UPDATE ad_campaigns campaigns
     SET status = 'inactive'
     WHERE campaigns.status = 'pending'
       AND campaigns.payment_id IS NOT NULL
       AND campaigns.created_at < now() - interval '30 minutes'
       AND EXISTS (
         SELECT 1 FROM payment_transactions
         WHERE payment_transactions.id = campaigns.payment_id
           AND payment_transactions.status = 'failed'
       )`,
  );
  const activated = await query(
    `UPDATE ad_campaigns campaigns
     SET status = 'active'
     WHERE campaigns.status = 'pending'
       AND campaigns.approval_status = 'approved'
       AND campaigns.start_date <= CURRENT_DATE
       AND campaigns.end_date >= CURRENT_DATE
       AND (campaigns.payment_id IS NULL OR EXISTS (
         SELECT 1 FROM payment_transactions
         WHERE payment_transactions.id = campaigns.payment_id
           AND payment_transactions.status = 'success'
       ))
       AND NOT EXISTS (
         SELECT 1 FROM ad_campaigns other
         WHERE other.id <> campaigns.id
           AND other.ad_space = campaigns.ad_space
           AND EXISTS (
             SELECT 1 FROM ad_spaces
             WHERE ad_spaces.placement_key = campaigns.ad_space
               AND ad_spaces.exclusive_booking = TRUE
           )
           AND other.status IN ('pending', 'active')
           AND other.approval_status <> 'rejected'
           AND daterange(other.start_date, other.end_date, '[]')
             && daterange(campaigns.start_date, campaigns.end_date, '[]')
       )
     RETURNING id`,
  );
  return { expired: expired.rowCount, abandoned: abandoned.rowCount, activated: activated.rowCount };
}
