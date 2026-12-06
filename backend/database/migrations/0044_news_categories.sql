CREATE TABLE news_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  name_en VARCHAR(120),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_news_categories_name_ci
  ON news_categories (lower(name));

INSERT INTO news_categories (name, name_en, sort_order)
SELECT seeded.name, seeded.name_en, seeded.sort_order
FROM (VALUES
  ('राष्ट्रिय', 'National', 1),
  ('राजनीति तथा शासन', 'Politics and Governance', 2),
  ('अर्थ/व्यापार', 'Economy/Business', 3),
  ('प्रविधि', 'Technology', 4),
  ('समाज', 'Society', 5),
  ('शिक्षा', 'Education', 6),
  ('स्वास्थ्य', 'Health', 7),
  ('पर्यटन', 'Tourism', 8),
  ('कृषि', 'Agriculture', 9),
  ('विश्व', 'World', 10),
  ('खेलकुद', 'Sports', 11),
  ('मनोरञ्जन', 'Entertainment', 12),
  ('स्थानीय तथा समुदाय', 'Local and community', 13)
) AS seeded(name, name_en, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM news_categories existing WHERE lower(existing.name) = lower(seeded.name)
);
