import { query } from "../config/db.js";
import { trackSchema } from "../validators/track.validators.js";

const typeLabels = {
  job_application: "रोजगारी आवेदन",
  buy_request: "किनुको अनुरोध",
  business_enquiry: "व्यवसाय सोधपुछ",
  contact: "सम्पर्क अनुरोध",
  research: "अनुसन्धान अनुरोध",
  directory_listing: "व्यवसाय लिस्टिङ",
};

const statusLabels = {
  pending: "Pending",
  in_progress: "In progress",
  resolved: "Resolved",
  completed: "Completed",
  rejected: "Rejected",
  published: "Published / प्रकाशित",
};

const trackedQuery = `
  SELECT * FROM (
    SELECT 'job_application' AS type, reference_code, job_title AS title,
           company_name AS subtitle, status, created_at, updated_at
    FROM job_applications
    WHERE reference_code = $1 AND email = $2
    UNION ALL
    SELECT 'buy_request', reference_code, listing_title, NULL, status, created_at, updated_at
    FROM buy_requests
    WHERE reference_code = $1 AND email = $2
    UNION ALL
    SELECT 'business_enquiry', enquiries.reference_code, listings.business_name, NULL,
           enquiries.status, enquiries.created_at, enquiries.updated_at
    FROM directory_enquiries enquiries
    LEFT JOIN directory_listings listings ON listings.id = enquiries.listing_id
    WHERE enquiries.reference_code = $1 AND enquiries.email = $2
    UNION ALL
    SELECT 'contact', reference_code, subject, organization, status, created_at, updated_at
    FROM contact_messages
    WHERE reference_code = $1 AND email = $2
    UNION ALL
    SELECT 'research', reference_code, research_type, organization, status, created_at, updated_at
    FROM research_requests
    WHERE reference_code = $1 AND email = $2
    UNION ALL
    SELECT 'directory_listing', listings.reference_code, listings.business_name,
           CASE
             WHEN listings.is_premium_listing AND listings.premium_expires_at IS NULL
               THEN 'Premium · भुक्तानी प्रमाणीकरण बाँकी'
             WHEN listings.is_premium_listing AND listings.premium_expires_at > now()
               THEN 'Premium · म्याद ' || to_char(listings.premium_expires_at, 'YYYY-MM-DD')
             ELSE 'Free'
           END
           || CASE payments.status
                WHEN 'success' THEN ' · भुक्तानी पुष्टिएको'
                WHEN 'pending' THEN ' · भुक्तानी समीक्षामा'
                WHEN 'failed' THEN ' · भुक्तानी असफल'
                WHEN 'refunded' THEN ' · भुक्तानी फिर्ता'
                ELSE ''
              END AS subtitle,
           listings.status, listings.created_at, listings.updated_at
    FROM directory_listings listings
    LEFT JOIN LATERAL (
      SELECT status FROM payment_transactions
      WHERE directory_listing_id = listings.id AND purpose = 'premium'
      ORDER BY created_at DESC LIMIT 1
    ) payments ON TRUE
    WHERE listings.reference_code = $1 AND listings.email = $2
  ) AS tracked
  ORDER BY created_at DESC
  LIMIT 1`;

export async function track(req, res, next) {
  const parsed = trackSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Validation failed",
      details: parsed.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
    });
  }
  try {
    const reference = parsed.data.reference.toUpperCase();
    const result = await query(trackedQuery, [reference, parsed.data.email]);
    const row = result.rows[0];
    if (!row) {
      return res.status(404).json({ error: "त्यो reference र इमेल मिल्ने अनुरोध भेटिएन।" });
    }
    res.json({
      item: {
        type: row.type,
        type_label: typeLabels[row.type] || row.type,
        reference_code: row.reference_code,
        title: row.title,
        subtitle: row.subtitle,
        status: row.status,
        status_label: statusLabels[row.status] || row.status,
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
    });
  } catch (error) {
    next(error);
  }
}
