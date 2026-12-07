import { randomBytes } from "node:crypto";
import { query, withTransaction } from "../config/db.js";

// Premium-only profile fields are public only while the premium period is
// running (mirrors search/searchQueries.js); an expired or unpaid listing is
// shown as a free listing even before the expiry sweep clears its flags.
const PREMIUM_ACTIVE = "(is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()))";
const PUBLIC_DIRECTORY_COLUMNS = `id::text, reference_code, business_name AS title,
  CASE WHEN ${PREMIUM_ACTIVE} THEN tagline END AS tagline, description,
  category, city, province, phone,
  CASE WHEN ${PREMIUM_ACTIVE} THEN secondary_phone END AS secondary_phone, email, website,
  CASE WHEN ${PREMIUM_ACTIVE} THEN physical_address END AS physical_address,
  CASE WHEN ${PREMIUM_ACTIVE} THEN working_hours END AS working_hours,
  CASE WHEN ${PREMIUM_ACTIVE} THEN established_year END AS established_year,
  CASE WHEN ${PREMIUM_ACTIVE} THEN highlights ELSE '[]'::jsonb END AS highlights,
  CASE WHEN ${PREMIUM_ACTIVE} THEN logo_url END AS logo_url,
  CASE WHEN ${PREMIUM_ACTIVE} THEN cover_image_url END AS cover_image_url,
  CASE WHEN ${PREMIUM_ACTIVE} THEN gallery_images ELSE '[]'::jsonb END AS gallery_images,
  CASE WHEN ${PREMIUM_ACTIVE} THEN promotional_video_url END AS promotional_video_url,
  CASE WHEN ${PREMIUM_ACTIVE} THEN products_services ELSE '[]'::jsonb END AS products_services,
  CASE WHEN ${PREMIUM_ACTIVE} THEN social_links ELSE '{}'::jsonb END AS social_links,
  (is_featured AND (premium_expires_at IS NULL OR premium_expires_at > now())) AS is_featured,
  published_at, ${PREMIUM_ACTIVE} AS is_premium_listing,
  CASE WHEN ${PREMIUM_ACTIVE} THEN premium_expires_at END AS premium_expires_at`;
const ACTIVE_FEATURED = "(is_featured AND (premium_expires_at IS NULL OR premium_expires_at > now()))";

export async function listJobs({
  q, category, location, employmentType, experience, minSalary, maxSalary, salary, page, limit, sort,
}) {
  const values = [];
  const conditions = ["status = 'published'", "(closes_at IS NULL OR closes_at >= CURRENT_DATE)"];
  const add = (value) => {
    values.push(value);
    return `$${values.length}`;
  };
  if (q) conditions.push(`search_text ILIKE '%' || ${add(q)} || '%'`);
  if (category) conditions.push(`lower(category) = lower(${add(category)})`);
  if (location) conditions.push(`(lower(location) LIKE lower(${add(`%${location}%`)}) OR lower(province) LIKE lower(${add(`%${location}%`)}) OR lower(district) LIKE lower(${add(`%${location}%`)}) )`);
  if (employmentType) conditions.push(`lower(employment_type) = lower(${add(employmentType)})`);
  if (experience) conditions.push(`lower(experience_level) = lower(${add(experience)})`);
  if (salary === "negotiable") conditions.push("salary_negotiable = TRUE");
  if (minSalary !== undefined) conditions.push(`COALESCE(salary_max, salary_min) >= ${add(minSalary)}`);
  if (maxSalary !== undefined) conditions.push(`salary_min <= ${add(maxSalary)}`);
  const order = sort === "deadline"
    ? "closes_at ASC NULLS LAST"
    : "is_featured DESC, published_at DESC NULLS LAST";
  return paginatedList({
    table: "job_posts",
    columns: `id::text, title, company_name, description, requirements, category,
            subcategory, location, province, district, employment_type, experience_level,
            salary_min, salary_max, salary_negotiable, salary_text, vacancies,
            responsibilities, benefits, application_url, application_instructions,
            closes_at, is_featured, published_at, view_count`,
    conditions,
    values,
    order,
    page,
    limit,
  });
}

/**
 * Shared public list query: runs the page and its total count in parallel
 * (they are independent) and returns the common { items, pagination } shape.
 * `conditions`/`order`/`columns` are server-built SQL; user input is only in `values`.
 */
async function paginatedList({ table, columns, conditions, values, order, page, limit }) {
  const where = `WHERE ${conditions.join(" AND ")}`;
  const pageValues = [...values, limit, (page - 1) * limit];
  const [count, rows] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total FROM ${table} ${where}`, values),
    query(
      `SELECT ${columns}
       FROM ${table} ${where}
       ORDER BY ${order}
       LIMIT $${pageValues.length - 1} OFFSET $${pageValues.length}`,
      pageValues,
    ),
  ]);
  const total = count.rows[0].total;
  return { items: rows.rows, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

export async function getJob(id, { db = { query } } = {}) {
  const result = await db.query(
    `UPDATE job_posts SET view_count = view_count + 1
     WHERE id = $1 AND status = 'published'
       AND (closes_at IS NULL OR closes_at >= CURRENT_DATE)
     RETURNING id::text, title, company_name, description, requirements, category,
               subcategory, location, province, district, employment_type,
               experience_level, salary_min, salary_max, salary_negotiable,
               salary_text, vacancies, responsibilities, benefits, application_url,
               application_instructions, screening_questions, closes_at,
               is_featured, published_at, view_count, owner_user_id`,
    [id],
  );
  return result.rows[0] || null;
}

/** Saves a published job; returns null when no such public job exists. Idempotent. */
export async function saveJob(userId, jobId, { db = { query } } = {}) {
  const result = await db.query(
    `WITH job AS (
       SELECT id FROM job_posts
       WHERE id = $2 AND status = 'published'
         AND (closes_at IS NULL OR closes_at >= CURRENT_DATE)
     ),
     inserted AS (
       INSERT INTO saved_jobs (user_id, job_id)
       SELECT $1::uuid, id FROM job
       ON CONFLICT DO NOTHING
       RETURNING job_id
     )
     SELECT id AS job_id FROM job`,
    [userId, jobId],
  );
  return result.rows[0] || null;
}

export async function unsaveJob(userId, jobId) {
  await query("DELETE FROM saved_jobs WHERE user_id = $1 AND job_id = $2", [userId, jobId]);
}

export async function listSavedJobs(userId) {
  const result = await query(
    `SELECT j.id::text, j.title, j.company_name, j.location, j.category,
            j.employment_type, j.closes_at, j.published_at, s.created_at AS saved_at
     FROM saved_jobs s
     JOIN job_posts j ON j.id = s.job_id
     WHERE s.user_id = $1
     ORDER BY s.created_at DESC
     LIMIT 500`,
    [userId],
  );
  return result.rows;
}

export async function upsertCandidateProfile(userId, payload) {
  const result = await query(
    `INSERT INTO candidate_profiles
       (user_id, headline, objective, expected_salary, availability,
        preferred_categories, preferred_locations, languages, certifications, portfolio_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (user_id) DO UPDATE SET
       headline = EXCLUDED.headline,
       objective = EXCLUDED.objective,
       expected_salary = EXCLUDED.expected_salary,
       availability = EXCLUDED.availability,
       preferred_categories = EXCLUDED.preferred_categories,
       preferred_locations = EXCLUDED.preferred_locations,
       languages = EXCLUDED.languages,
       certifications = EXCLUDED.certifications,
       portfolio_url = EXCLUDED.portfolio_url,
       updated_at = now()
     RETURNING *`,
    [
      userId,
      payload.headline || null,
      payload.objective || null,
      payload.expected_salary ?? null,
      payload.availability || null,
      payload.preferred_categories || [],
      payload.preferred_locations || [],
      payload.languages || [],
      payload.certifications || [],
      payload.portfolio_url || null,
    ],
  );
  return result.rows[0] || null;
}

export async function getCandidateProfile(userId) {
  const result = await query(
    `SELECT * FROM candidate_profiles WHERE user_id = $1`,
    [userId],
  );
  return result.rows[0] || null;
}

export async function upsertCompany(userId, payload) {
  const result = await query(
    `INSERT INTO companies
       (owner_user_id, name, description, industry, website, phone, email,
        address, province, district, city)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (owner_user_id) DO UPDATE SET
       name = EXCLUDED.name,
       description = EXCLUDED.description,
       industry = EXCLUDED.industry,
       website = EXCLUDED.website,
       phone = EXCLUDED.phone,
       email = EXCLUDED.email,
       address = EXCLUDED.address,
       province = EXCLUDED.province,
       district = EXCLUDED.district,
       city = EXCLUDED.city,
       updated_at = now()
     RETURNING *`,
    [
      userId,
      payload.name,
      payload.description || "",
      payload.industry || null,
      payload.website || null,
      payload.phone || null,
      payload.email || null,
      payload.address || null,
      payload.province || null,
      payload.district || null,
      payload.city || null,
    ],
  );
  return result.rows[0] || null;
}

export async function getCompany(userId) {
  const result = await query("SELECT * FROM companies WHERE owner_user_id = $1", [userId]);
  return result.rows[0] || null;
}

export async function createJob(ownerUserId, payload) {
  const company = await getCompany(ownerUserId);
  const result = await query(
    `INSERT INTO job_posts
       (title, company_name, description, requirements, category, subcategory,
        location, province, district, employment_type, experience_level,
        salary_min, salary_max, salary_negotiable, salary_text,
        application_url, closes_at, status, owner_user_id, company_id,
        vacancies, responsibilities, benefits, application_instructions,
        screening_questions)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'pending',$18,$19,$20,$21,$22,$23,$24)
     RETURNING *`,
    [
      payload.title,
      payload.company_name,
      payload.description,
      payload.requirements || "",
      payload.category,
      payload.subcategory || null,
      payload.location || null,
      payload.province || null,
      payload.district || null,
      payload.employment_type || null,
      payload.experience_level || null,
      payload.salary_min ?? null,
      payload.salary_max ?? null,
      payload.salary_negotiable || false,
      payload.salary_negotiable ? "Negotiable" : null,
      payload.application_url || null,
      payload.closes_at || null,
      ownerUserId,
      company?.id || null,
      payload.vacancies,
      payload.responsibilities || "",
      payload.benefits || "",
      payload.application_instructions || null,
      JSON.stringify(payload.screening_questions || []),
    ],
  );
  return result.rows[0] || null;
}

export async function listOwnerJobs(ownerUserId) {
  const result = await query(
    `SELECT * FROM job_posts WHERE owner_user_id = $1
     ORDER BY created_at DESC`,
    [ownerUserId],
  );
  return result.rows;
}

/**
 * Owner edit of a job/listing. Column names come only from the `allowed`
 * whitelist. Edits to a live post send it back to moderation so approved
 * content cannot be swapped for unreviewed content.
 */
async function updateOwnedRecord(table, allowed, ownerUserId, id, payload, extraAssignments = []) {
  const columns = Object.keys(payload).filter((key) => allowed.includes(key));
  if (!columns.length) return null;
  const values = [];
  const assignments = columns.map((column) => {
    values.push(payload[column] ?? null);
    return `${column} = $${values.length}`;
  });
  values.push(ownerUserId, id);
  try {
    const result = await query(
      `UPDATE ${table}
       SET ${[...assignments, ...extraAssignments].join(", ")},
           status = CASE WHEN status = 'published' THEN 'pending' ELSE status END,
           updated_at = now()
       WHERE owner_user_id = $${values.length - 1} AND id = $${values.length}
       RETURNING *`,
      values,
    );
    return result.rows[0] || null;
  } catch (error) {
    // e.g. salary_min raised above the stored salary_max.
    if (error.code === "23514") {
      throw Object.assign(new Error("The updated values conflict with the existing record"), { status: 400 });
    }
    throw error;
  }
}

export async function updateOwnerJob(ownerUserId, jobId, payload) {
  const allowed = [
    "title", "category", "subcategory", "location", "province", "district",
    "employment_type", "experience_level", "vacancies", "salary_min",
    "salary_max", "salary_negotiable", "description", "responsibilities",
    "requirements", "benefits", "application_url", "application_instructions",
    "closes_at",
  ];
  const extra = payload.salary_negotiable === undefined
    ? []
    : [`salary_text = ${payload.salary_negotiable ? "'Negotiable'" : "NULL"}`];
  return updateOwnedRecord("job_posts", allowed, ownerUserId, jobId, payload, extra);
}

export async function listMarketplaceCategories() {
  const result = await query(
    `SELECT id::text, name, slug, parent_id::text, sort_order
     FROM marketplace_categories
     WHERE is_active = TRUE
     ORDER BY sort_order, name`,
  );
  return result.rows;
}

export function buildPublicFilterOptions(directoryRows, jobRows, marketplaceRows) {
  const groupedJobs = { category: [], location: [], experience: [], employmentType: [] };
  jobRows.forEach(({ option_type: type, value }) => groupedJobs[type].push(value));
  const groupedMarketplace = { category: [], location: [] };
  marketplaceRows.forEach(({ option_type: type, value }) => groupedMarketplace[type].push(value));
  const valuesFor = (rows, type) => rows
    .filter((row) => row.option_type === type)
    .map((row) => row.value);
  return {
    directoryCategories: valuesFor(directoryRows, "category"),
    directoryProvinces: valuesFor(directoryRows, "province"),
    jobCategories: groupedJobs.category,
    jobLocations: groupedJobs.location,
    jobExperienceLevels: groupedJobs.experience,
    jobEmploymentTypes: groupedJobs.employmentType,
    marketplaceCategories: groupedMarketplace.category,
    marketplaceLocations: groupedMarketplace.location,
  };
}

export async function listPublicFilterOptions() {
  const [directory, jobs, marketplace] = await Promise.all([
    query(
      `SELECT option_type, value FROM (
         SELECT DISTINCT option_type, BTRIM(option_value) AS value
         FROM (
           SELECT 'category' AS option_type, category AS option_value
           FROM directory_listings
           WHERE status = 'published'
           UNION ALL
           SELECT 'province', province
           FROM directory_listings
           WHERE status = 'published'
         ) values_by_type
         WHERE NULLIF(BTRIM(option_value), '') IS NOT NULL
       ) options
       ORDER BY option_type, LOWER(value), value`,
    ),
    query(
      `SELECT option_type, value FROM (
         SELECT DISTINCT option_type, BTRIM(option_value) AS value
         FROM (
           SELECT 'category' AS option_type, category AS option_value
           FROM job_posts
           WHERE status = 'published' AND (closes_at IS NULL OR closes_at >= CURRENT_DATE)
           UNION ALL
           SELECT 'location', location
           FROM job_posts
           WHERE status = 'published' AND (closes_at IS NULL OR closes_at >= CURRENT_DATE)
           UNION ALL
           SELECT 'location', province
           FROM job_posts
           WHERE status = 'published' AND (closes_at IS NULL OR closes_at >= CURRENT_DATE)
           UNION ALL
           SELECT 'location', district
           FROM job_posts
           WHERE status = 'published' AND (closes_at IS NULL OR closes_at >= CURRENT_DATE)
           UNION ALL
           SELECT 'experience', experience_level
           FROM job_posts
           WHERE status = 'published' AND (closes_at IS NULL OR closes_at >= CURRENT_DATE)
           UNION ALL
           SELECT 'employmentType', employment_type
           FROM job_posts
           WHERE status = 'published' AND (closes_at IS NULL OR closes_at >= CURRENT_DATE)
         ) values_by_type
         WHERE NULLIF(BTRIM(option_value), '') IS NOT NULL
       ) options
       ORDER BY option_type, LOWER(value), value`,
    ),
    query(
      `SELECT option_type, value FROM (
         SELECT DISTINCT option_type, BTRIM(option_value) AS value
         FROM (
           SELECT 'category' AS option_type, category AS option_value
           FROM marketplace_listings
           WHERE status = 'published' AND (expires_at IS NULL OR expires_at >= CURRENT_DATE)
           UNION ALL
           SELECT 'location', location
           FROM marketplace_listings
           WHERE status = 'published' AND (expires_at IS NULL OR expires_at >= CURRENT_DATE)
           UNION ALL
           SELECT 'location', province
           FROM marketplace_listings
           WHERE status = 'published' AND (expires_at IS NULL OR expires_at >= CURRENT_DATE)
           UNION ALL
           SELECT 'location', district
           FROM marketplace_listings
           WHERE status = 'published' AND (expires_at IS NULL OR expires_at >= CURRENT_DATE)
         ) values_by_type
         WHERE NULLIF(BTRIM(option_value), '') IS NOT NULL
       ) options
       ORDER BY option_type, LOWER(value), value`,
    ),
  ]);
  return buildPublicFilterOptions(directory.rows, jobs.rows, marketplace.rows);
}

export async function listListings({ q, category, location, condition, minPrice, maxPrice, page, limit, sort }) {
  const values = [];
  const conditions = ["status = 'published'", "(expires_at IS NULL OR expires_at >= CURRENT_DATE)"];
  const add = (value) => {
    values.push(value);
    return `$${values.length}`;
  };
  if (q) conditions.push(`(lower(title) LIKE lower(${add(`%${q}%`)}) OR lower(description) LIKE lower(${add(`%${q}%`)}) OR lower(search_text) LIKE lower(${add(`%${q}%`)}) )`);
  if (category) conditions.push(`lower(category) = lower(${add(category)})`);
  if (location) conditions.push(`(lower(location) LIKE lower(${add(`%${location}%`)}) OR lower(province) LIKE lower(${add(`%${location}%`)}) OR lower(district) LIKE lower(${add(`%${location}%`)}) )`);
  if (condition) conditions.push(`lower(condition) = lower(${add(condition)})`);
  if (minPrice !== undefined) conditions.push(`price >= ${add(minPrice)}`);
  if (maxPrice !== undefined) conditions.push(`price <= ${add(maxPrice)}`);
  const order = sort === "price_low"
    ? "price ASC NULLS LAST"
    : sort === "price_high"
      ? "price DESC NULLS LAST"
      : "is_featured DESC, published_at DESC NULLS LAST";
  return paginatedList({
    table: "marketplace_listings",
    columns: `id::text, title, description, category, subcategory, condition, price,
            price_negotiable, location, province, district, brand, specifications,
            seller_name, published_at, expires_at, is_featured, view_count`,
    conditions,
    values,
    order,
    page,
    limit,
  });
}

export async function getListing(id) {
  // Same visibility rule as the public list: expired listings are not public.
  const [result, images] = await Promise.all([
    query(
      `UPDATE marketplace_listings SET view_count = view_count + 1
       WHERE id = $1 AND status = 'published'
         AND (expires_at IS NULL OR expires_at >= CURRENT_DATE)
       RETURNING id::text, title, description, category, subcategory, condition,
                 price, price_negotiable, location, province, district, brand,
                 specifications, seller_name, seller_phone, whatsapp,
                 published_at, expires_at, is_featured, view_count, owner_user_id`,
      [id],
    ),
    query(
      `SELECT id::text, file_id::text, public_url, sort_order
       FROM listing_images WHERE listing_id = $1 ORDER BY sort_order, created_at`,
      [id],
    ),
  ]);
  if (!result.rows[0]) return null;
  return { ...result.rows[0], images: images.rows };
}

export async function createListing(ownerUserId, payload) {
  return withTransaction(async (client) => {
    const result = await client.query(
      `INSERT INTO marketplace_listings
         (title, description, category, subcategory, condition, price,
          price_negotiable, location, province, district, brand, specifications,
          seller_name, seller_phone, expires_at, status, owner_user_id,
          published_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
               CURRENT_DATE + 30, 'pending', $15, NULL)
       RETURNING *`,
      [
        payload.title,
        payload.description,
        payload.category,
        payload.subcategory || null,
        payload.condition,
        payload.price ?? null,
        payload.price_negotiable || false,
        payload.location || null,
        payload.province || null,
        payload.district || null,
        payload.brand || null,
        JSON.stringify(payload.specifications || {}),
        payload.seller_name,
        payload.seller_phone || null,
        ownerUserId,
      ],
    );
    return result.rows[0];
  });
}

export async function updateOwnerListing(ownerUserId, listingId, payload) {
  const allowed = [
    "title", "description", "category", "subcategory", "condition", "price",
    "price_negotiable", "location", "province", "district", "brand",
    "specifications", "seller_name", "seller_phone", "whatsapp",
  ];
  const record = payload.specifications === undefined
    ? payload
    : { ...payload, specifications: JSON.stringify(payload.specifications) };
  return updateOwnedRecord("marketplace_listings", allowed, ownerUserId, listingId, record);
}

export async function deactivateOwnerListing(ownerUserId, listingId, { db = { query } } = {}) {
  const result = await db.query(
    `UPDATE marketplace_listings
     SET status = CASE WHEN status = 'published' THEN 'pending' ELSE status END,
         updated_at = now()
     WHERE owner_user_id = $1 AND id = $2 AND status IN ('published', 'pending')
     RETURNING id`,
    [ownerUserId, listingId],
  );
  return result.rows[0] || null;
}

export async function listDirectory({ q, category, location, province, featured, page, limit, sort }) {
  const values = [];
  const conditions = ["status = 'published'"];
  const add = (value) => {
    values.push(value);
    return `$${values.length}`;
  };
  if (q) conditions.push(`search_text ILIKE '%' || ${add(q)} || '%'`);
  if (category) conditions.push(`lower(category) = lower(${add(category)})`);
  if (location) conditions.push(`(lower(city) LIKE lower(${add(`%${location}%`)}) OR lower(province) LIKE lower(${add(`%${location}%`)}) OR lower(physical_address) LIKE lower(${add(`%${location}%`)}) )`);
  if (province) conditions.push(`lower(province) = lower(${add(province)})`);
  if (featured) conditions.push(ACTIVE_FEATURED);
  const order = sort === "name"
    ? "business_name ASC"
    : sort === "oldest"
      ? "published_at ASC NULLS LAST"
      : `${ACTIVE_FEATURED} DESC, published_at DESC NULLS LAST`;
  return paginatedList({
    table: "directory_listings",
    columns: `${PUBLIC_DIRECTORY_COLUMNS}, profile_views, enquiry_count`,
    conditions,
    values,
    order,
    page,
    limit,
  });
}

export async function getDirectoryListing(id) {
  const result = await query(
    `UPDATE directory_listings SET profile_views = profile_views + 1
     WHERE id = $1 AND status = 'published'
     RETURNING ${PUBLIC_DIRECTORY_COLUMNS}`,
    [id],
  );
  return result.rows[0] || null;
}

/** Returns null when the listing is not public; otherwise toggles atomically. */
export async function toggleFavorite(userId, listingId) {
  const removed = await query(
    "DELETE FROM listing_favorites WHERE user_id = $1 AND listing_id = $2 RETURNING listing_id",
    [userId, listingId],
  );
  if (removed.rows[0]) return { saved: false };
  const inserted = await query(
    `INSERT INTO listing_favorites (user_id, listing_id)
     SELECT $1::uuid, id FROM marketplace_listings WHERE id = $2 AND status = 'published'
     ON CONFLICT DO NOTHING
     RETURNING listing_id`,
    [userId, listingId],
  );
  if (inserted.rows[0]) return { saved: true };
  const listing = await query(
    "SELECT 1 FROM marketplace_listings WHERE id = $1 AND status = 'published'",
    [listingId],
  );
  // A concurrent request already inserted the favourite.
  return listing.rows[0] ? { saved: true } : null;
}

export async function listFavorites(userId) {
  const result = await query(
    `SELECT l.id::text, l.title, l.category, l.location, l.price,
            l.price_negotiable, l.condition, l.published_at, f.created_at AS saved_at
     FROM listing_favorites f
     JOIN marketplace_listings l ON l.id = f.listing_id
     WHERE f.user_id = $1
     ORDER BY f.created_at DESC
     LIMIT 500`,
    [userId],
  );
  return result.rows;
}

export async function createInquiry({ listingId, buyerUserId, payload }) {
  const referenceCode = `BUY-${randomBytes(4).toString("hex").toUpperCase()}`;
  const result = await query(
    `INSERT INTO listing_inquiries
       (reference_code, listing_id, buyer_user_id, name, email, phone, message)
     SELECT $1::text, id, $3::uuid, $4::text, $5::text, $6::text, $7::text
     FROM marketplace_listings
     WHERE id = $2 AND status = 'published'
     RETURNING id::text, reference_code, status, created_at`,
    [
      referenceCode,
      listingId,
      buyerUserId || null,
      payload.name,
      payload.email || null,
      payload.phone || null,
      payload.message,
    ],
  );
  // null: the listing is not public, so it cannot receive buyer enquiries.
  return result.rows[0] || null;
}

export async function createReport({ listingId, reporterUserId, payload }) {
  const result = await query(
    `INSERT INTO listing_reports
       (listing_id, reporter_user_id, reason, details)
     SELECT id, $2::uuid, $3::text, $4::text
     FROM marketplace_listings
     WHERE id = $1 AND status IN ('published', 'sold')
     RETURNING id::text, status, created_at`,
    [listingId, reporterUserId || null, payload.reason, payload.details || null],
  );
  return result.rows[0] || null;
}
