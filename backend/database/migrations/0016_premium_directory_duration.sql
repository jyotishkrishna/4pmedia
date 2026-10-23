ALTER TABLE premium_subscriptions
  ADD COLUMN duration_months SMALLINT CHECK (duration_months IS NULL OR duration_months BETWEEN 1 AND 120);
