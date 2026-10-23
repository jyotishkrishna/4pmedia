ALTER TABLE directory_listings
  ADD COLUMN is_premium_listing BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN wallet_payment_method TEXT,
  ADD COLUMN wallet_payment_reference VARCHAR(160);

ALTER TABLE payment_transactions
  DROP CONSTRAINT payment_transactions_gateway_check,
  ADD CONSTRAINT payment_transactions_gateway_check
    CHECK (gateway IN ('manual', 'esewa', 'khalti', 'stripe', 'other', 'esewa_wallet', 'khalti_wallet'));
