ALTER TABLE users
  ADD COLUMN business_type VARCHAR(30),
  ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;

UPDATE users
SET business_type = 'business_owner'
WHERE account_type = 'business';

ALTER TABLE users
  ADD CONSTRAINT users_business_type_check CHECK (
    (account_type = 'business' AND business_type IN ('employer', 'seller', 'business_owner'))
    OR (account_type <> 'business' AND business_type IS NULL)
  );

CREATE INDEX idx_users_business_type ON users (business_type)
  WHERE business_type IS NOT NULL;
