import { randomBytes } from "node:crypto";
import { query, withTransaction } from "../config/db.js";

export async function listJobs({ q, category, location, employmentType, experience, page, limit, sort }) {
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
  const where = `WHERE ${conditions.join(" AND ")}`;
  const countParams = values;
  const count = await query(`SELECT COUNT(*)::int AS total FROM job_posts ${where}`, countParams);
  const order = sort === "deadline"
    ? "closes_at ASC NULLS LAST"
    : "is_featured DESC, published_at DESC NULLS LAST";
  values.push(limit, (page - 1) * limit);
  const rows = await query(
    `SELECT id::text, title, company_name, description, requirements, category,
            subcategory, location, province, district, employment_type, experience_level,
            salary_min, salary_max, salary_negotiable, salary_text, vacancies,
            responsibilities, benefits, application_url, application_instructions,
            closes_at, is_featured, published_at, view_count
     FROM job_posts ${where}
     ORDER BY ${order}
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { items: rows.rows, pagination: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) } };
}

export async function getJob(id) {
  const result = await query(
    `UPDATE job_posts SET view_count = view_count + 1
     WHERE id = $1 AND status = 'published'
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

export async function saveJob(userId, jobId) {
  const result = await query(
    `INSERT INTO saved_jobs (user_id, job_id)
     VALUES ($1, $2) ON CONFLICT DO NOTHING
     RETURNING job_id`,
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
     ORDER BY s.created_at DESC`,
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

export async function updateOwnerJob(ownerUserId, jobId, payload) {
  const allowed = [
    "title", "category", "subcategory", "location", "province", "district",
    "employment_type", "experience_level", "vacancies", "salary_min",
    "salary_max", "salary_negotiable", "description", "responsibilities",
    "requirements", "benefits", "application_url", "application_instructions",
    "closes_at",
  ];
  const columns = Object.keys(payload).filter((key) => allowed.includes(key));
  if (!columns.length) return null;
  const assignments = [];
  const values = [];
  columns.forEach((column) => {
    values.push(payload[column]);
    assignments.push(`${column} = $${values.length}`);
  });
  values.push(ownerUserId, jobId);
  const result = await query(
    `UPDATE job_posts SET ${assignments.join(", ")}, updated_at = now()
     WHERE owner_user_id = $${values.length - 1} AND id = $${values.length}
     RETURNING *`,
    values,
  );
  return result.rows[0] || null;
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
  const where = `WHERE ${conditions.join(" AND ")}`;
  const count = await query(`SELECT COUNT(*)::int AS total FROM marketplace_listings ${where}`, values);
  const order = sort === "price_low"
    ? "price ASC NULLS LAST"
    : sort === "price_high"
      ? "price DESC NULLS LAST"
      : "is_featured DESC, published_at DESC NULLS LAST";
  values.push(limit, (page - 1) * limit);
  const rows = await query(
    `SELECT id::text, title, description, category, subcategory, condition, price,
            price_negotiable, location, province, district, brand, specifications,
            seller_name, published_at, expires_at, is_featured, view_count
     FROM marketplace_listings ${where}
     ORDER BY ${order}
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { items: rows.rows, pagination: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) } };
}

export async function getListing(id) {
  const result = await query(
    `UPDATE marketplace_listings SET view_count = view_count + 1
     WHERE id = $1 AND status = 'published'
     RETURNING id::text, title, description, category, subcategory, condition,
               price, price_negotiable, location, province, district, brand,
               specifications, seller_name, seller_phone, whatsapp,
               published_at, expires_at, is_featured, view_count, owner_user_id`,
    [id],
  );
  if (!result.rows[0]) return null;
  const images = await query(
    `SELECT id::text, file_id::text, public_url, sort_order
     FROM listing_images WHERE listing_id = $1 ORDER BY sort_order, created_at`,
    [id],
  );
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
  const columns = Object.keys(payload).filter((key) => allowed.includes(key));
  if (!columns.length) return null;
  const assignments = [];
  const values = [];
  columns.forEach((column) => {
    values.push(payload[column]);
    assignments.push(`${column} = $${values.length}`);
  });
  values.push(ownerUserId, listingId);
  const result = await query(
    `UPDATE marketplace_listings SET ${assignments.join(", ")}, updated_at = now()
     WHERE owner_user_id = $${values.length - 1} AND id = $${values.length}
     RETURNING *`,
    values,
  );
  return result.rows[0] || null;
}

export async function deactivateOwnerListing(ownerUserId, listingId) {
  const result = await query(
    `UPDATE marketplace_listings SET status = 'rejected', updated_at = now()
     WHERE owner_user_id = $1 AND id = $2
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
  if (featured) conditions.push("(is_featured = TRUE AND (premium_expires_at IS NULL OR premium_expires_at > now()))");
  const where = `WHERE ${conditions.join(" AND ")}`;
  const count = await query(`SELECT COUNT(*)::int AS total FROM directory_listings ${where}`, values);
  const order = sort === "name"
    ? "business_name ASC"
    : sort === "oldest"
      ? "published_at ASC NULLS LAST"
      : "is_featured DESC, published_at DESC NULLS LAST";
  values.push(limit, (page - 1) * limit);
  const rows = await query(
    `SELECT id::text, reference_code, business_name AS title, tagline, description,
            category, city, province, phone, secondary_phone, email, website,
            physical_address, working_hours, established_year, highlights,
            logo_url, cover_image_url, gallery_images, promotional_video_url,
            products_services, social_links, is_featured, published_at,
            is_premium_listing, premium_expires_at, profile_views, enquiry_count
     FROM directory_listings ${where}
     ORDER BY ${order}
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return {
    items: rows.rows,
    pagination: {
      page,
      limit,
      total: count.rows[0].total,
      pages: Math.ceil(count.rows[0].total / limit),
    },
  };
}

export async function getDirectoryListing(id) {
  const result = await query(
    `UPDATE directory_listings SET profile_views = profile_views + 1
     WHERE id = $1 AND status = 'published'
     RETURNING id::text, reference_code, business_name AS title, tagline, description,
               category, city, province, phone, secondary_phone, email, website,
               physical_address, working_hours, established_year, highlights,
               logo_url, cover_image_url, gallery_images, promotional_video_url,
               products_services, social_links, is_featured, published_at,
               is_premium_listing, premium_expires_at`,
    [id],
  );
  return result.rows[0] || null;
}

export async function toggleFavorite(userId, listingId) {
  const existing = await query(
    "SELECT 1 FROM listing_favorites WHERE user_id = $1 AND listing_id = $2",
    [userId, listingId],
  );
  if (existing.rows[0]) {
    await query("DELETE FROM listing_favorites WHERE user_id = $1 AND listing_id = $2", [userId, listingId]);
    return { saved: false };
  }
  await query(
    "INSERT INTO listing_favorites (user_id, listing_id) VALUES ($1,$2)",
    [userId, listingId],
  );
  return { saved: true };
}

export async function listFavorites(userId) {
  const result = await query(
    `SELECT l.id::text, l.title, l.category, l.location, l.price,
            l.price_negotiable, l.condition, l.published_at, f.created_at AS saved_at
     FROM listing_favorites f
     JOIN marketplace_listings l ON l.id = f.listing_id
     WHERE f.user_id = $1
     ORDER BY f.created_at DESC`,
    [userId],
  );
  return result.rows;
}

export async function createInquiry({ listingId, buyerUserId, payload }) {
  const referenceCode = `BUY-${randomBytes(4).toString("hex").toUpperCase()}`;
  const result = await query(
    `INSERT INTO listing_inquiries
       (reference_code, listing_id, buyer_user_id, name, email, phone, message)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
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
  return result.rows[0];
}

export async function createReport({ listingId, reporterUserId, payload }) {
  const result = await query(
    `INSERT INTO listing_reports
       (listing_id, reporter_user_id, reason, details)
     VALUES ($1,$2,$3,$4)
     RETURNING id::text, status, created_at`,
    [listingId, reporterUserId || null, payload.reason, payload.details || null],
  );
  return result.rows[0];
}
