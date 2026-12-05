const CONTENT_QUERIES = {
  news: `
    SELECT id::text AS id, 'news'::text AS type, title, summary AS description,
           NULL::text AS salary_text,
           category, NULL::text AS location, NULL::text AS organization,
           image_url,
           NULL::numeric AS price, NULL::boolean AS price_negotiable,
           published_at, NULL::text AS employment_type,
           NULL::text AS experience_level, NULL::numeric AS salary_min,
           NULL::numeric AS salary_max, NULL::boolean AS salary_negotiable,
           FALSE AS is_featured, NULL::jsonb AS profile,
           COALESCE(NULLIF(ingestion.source_name, ''), articles.source) AS source_name,
           search_text
    FROM articles
    LEFT JOIN LATERAL (
      SELECT news_ingestions.source_name FROM news_ingestions
      WHERE news_ingestions.article_id = articles.id
      ORDER BY news_ingestions.created_at DESC
      LIMIT 1
    ) AS ingestion ON TRUE
    WHERE content_type = 'news' AND status = 'published'
  `,
  business: `
    SELECT id::text AS id, 'business'::text AS type, title, summary AS description,
           NULL::text AS salary_text,
           category, NULL::text AS location, author AS organization, NULL::text AS image_url,
           NULL::numeric AS price, NULL::boolean AS price_negotiable,
           published_at, NULL::text AS employment_type,
           NULL::text AS experience_level, NULL::numeric AS salary_min,
           NULL::numeric AS salary_max, NULL::boolean AS salary_negotiable,
           FALSE AS is_featured, NULL::jsonb AS profile, NULL::text AS source_name,
           search_text
    FROM articles
    WHERE content_type = 'business' AND status = 'published'
  `,
  directory: `
    SELECT id::text AS id, 'directory'::text AS type, business_name AS title,
           description, NULL::text AS salary_text, category,
           concat_ws(', ', city, province) AS location,
           NULL::text AS organization, NULL::text AS image_url, NULL::numeric AS price,
           NULL::boolean AS price_negotiable, published_at,
           NULL::text AS employment_type, NULL::text AS experience_level,
           NULL::numeric AS salary_min, NULL::numeric AS salary_max,
           NULL::boolean AS salary_negotiable,
           (is_featured AND (premium_expires_at IS NULL OR premium_expires_at > now())) AS is_featured,
           jsonb_build_object(
             'tagline', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN tagline END,
             'established_year', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN established_year END,
             'phone', phone,
             'secondary_phone', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN secondary_phone END,
             'email', email,
             'website', website,
             'physical_address', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN physical_address END,
             'working_hours', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN working_hours END,
             'highlights', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN highlights ELSE '[]'::jsonb END,
             'logo_url', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN logo_url END,
             'cover_image_url', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN cover_image_url END,
             'gallery_images', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN gallery_images ELSE '[]'::jsonb END,
             'promotional_video_url', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN promotional_video_url END,
             'products_services', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN products_services ELSE '[]'::jsonb END,
             'social_links', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN social_links ELSE '{}'::jsonb END,
             'premium_expires_at', CASE WHEN is_premium_listing AND (premium_expires_at IS NULL OR premium_expires_at > now()) THEN premium_expires_at END
           ) AS profile, NULL::text AS source_name,
           search_text
    FROM directory_listings
    WHERE status = 'published'
  `,
  jobs: `
    SELECT id::text AS id, 'jobs'::text AS type, title, description,
           salary_text,
           category, location, company_name AS organization, NULL::text AS image_url,
           NULL::numeric AS price, NULL::boolean AS price_negotiable,
           published_at, employment_type,
           experience_level, salary_min, salary_max, salary_negotiable,
           FALSE AS is_featured, NULL::jsonb AS profile, NULL::text AS source_name,
           search_text
    FROM job_posts
    WHERE status = 'published' AND (closes_at IS NULL OR closes_at >= CURRENT_DATE)
  `,
  marketplace: `
    SELECT id::text AS id, 'marketplace'::text AS type, title, description,
           NULL::text AS salary_text,
           category, location, seller_name AS organization, NULL::text AS image_url, price,
           price_negotiable, published_at,
           NULL::text AS employment_type, NULL::text AS experience_level,
           NULL::numeric AS salary_min, NULL::numeric AS salary_max,
           NULL::boolean AS salary_negotiable, FALSE AS is_featured,
           NULL::jsonb AS profile, NULL::text AS source_name,
           search_text
    FROM marketplace_listings
    WHERE status = 'published' AND (expires_at IS NULL OR expires_at >= CURRENT_DATE)
  `,
};

const NEWS_CATEGORY_ALIASES = {
  राष्ट्रिय: ["राष्ट्रिय", "national"],
  "राजनीति तथा शासन": ["राजनीति तथा शासन", "राजनीति", "politics and governance", "politics"],
  "अर्थ/व्यापार": ["अर्थ/व्यापार", "अर्थतन्त्र", "व्यवसाय", "economy/business", "economy", "business"],
  प्रविधि: ["प्रविधि", "technology"],
  समाज: ["समाज", "society"],
  शिक्षा: ["शिक्षा", "education"],
  स्वास्थ्य: ["स्वास्थ्य", "health"],
  पर्यटन: ["पर्यटन", "tourism"],
  कृषि: ["कृषि", "agriculture"],
  विश्व: ["विश्व", "world"],
  खेलकुद: ["खेलकुद", "sports"],
  मनोरञ्जन: ["मनोरञ्जन", "entertainment"],
  "स्थानीय तथा समुदाय": ["स्थानीय तथा समुदाय", "local and community"],
};

function searchSource(type) {
  if (type !== "all") return CONTENT_QUERIES[type];
  return Object.values(CONTENT_QUERIES).join("\nUNION ALL\n");
}

export function buildSearchQueries(filters) {
  const values = [];
  const conditions = [];
  const addFilter = (condition, value) => {
    values.push(value);
    conditions.push(condition.replace("?", `$${values.length}`));
  };

  if (filters.q) {
    // ILIKE (not strpos) so the pg_trgm GIN index on search_text can be used.
    // The term stays a bound parameter; LIKE wildcards inside it are escaped so
    // user input can only ever match literally.
    addFilter(
      "search_text ILIKE '%' || replace(replace(replace(?, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%'",
      filters.q,
    );
  }
  if (filters.category) {
    const categoryAliases = filters.type === "news" ? NEWS_CATEGORY_ALIASES[filters.category] : null;
    if (categoryAliases) {
      addFilter("lower(category) = ANY(?)", categoryAliases.map((category) => category.toLowerCase()));
    } else {
      addFilter("lower(category) = lower(?)", filters.category);
    }
  }
  if (filters.location) addFilter("strpos(lower(location), lower(?)) > 0", filters.location);
  if (filters.employmentType) {
    addFilter("lower(employment_type) = lower(?)", filters.employmentType);
  }
  if (filters.experience) {
    addFilter("lower(experience_level) = lower(?)", filters.experience);
  }
  if (filters.salary === "negotiable") {
    conditions.push("salary_negotiable = TRUE");
  }
  if (filters.minSalary !== undefined) {
    addFilter("COALESCE(salary_max, salary_min) >= ?", filters.minSalary);
  }
  if (filters.maxSalary !== undefined) {
    addFilter("salary_min <= ?", filters.maxSalary);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const source = searchSource(filters.type);
  const count = {
    text: `SELECT COUNT(*)::int AS total FROM (${source}) AS searchable ${where}`,
    values,
  };
  const pageValues = [...values, filters.limit, (filters.page - 1) * filters.limit];
  const results = {
    text: `SELECT id, type, title, description, salary_text, category, location,
                  organization, image_url, price, price_negotiable, published_at, is_featured, profile,
                  source_name
           FROM (${source}) AS searchable ${where}
           ORDER BY is_featured DESC, published_at DESC NULLS LAST, title ASC
           LIMIT $${pageValues.length - 1} OFFSET $${pageValues.length}`,
    values: pageValues,
  };

  return { count, results };
}
