CREATE TABLE premium_wallet_qr_codes (
  payment_method TEXT PRIMARY KEY
    CHECK (payment_method IN ('esewa_wallet', 'khalti_wallet')),
  file_id UUID NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
