-- 0026_directory_listing_references.sql
-- Every business listing now carries a public reference code so advertisers can
-- track status and upgrade a FREE listing to PREMIUM without creating a duplicate.
-- Prefix is LST- (not DIR-): DIR- is already used by directory_enquiries, and both
-- feed the Track page — distinct prefixes keep the responses unambiguous.

ALTER TABLE directory_listings
  ADD COLUMN reference_code VARCHAR(20);

-- Backfill existing rows with collision-checked random codes.
DO $$
DECLARE
  listing_row RECORD;
  candidate TEXT;
BEGIN
  FOR listing_row IN SELECT id FROM directory_listings WHERE reference_code IS NULL LOOP
    LOOP
      candidate := 'LST-' || upper(substr(md5(random()::text || clock_timestamp()::text || listing_row.id::text), 1, 8));
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM directory_listings WHERE reference_code = candidate
      );
    END LOOP;
    UPDATE directory_listings SET reference_code = candidate WHERE id = listing_row.id;
  END LOOP;
END $$;

ALTER TABLE directory_listings
  ALTER COLUMN reference_code SET NOT NULL;

CREATE UNIQUE INDEX idx_directory_listings_reference_code
  ON directory_listings (reference_code);
