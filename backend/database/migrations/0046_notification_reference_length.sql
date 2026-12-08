-- Staff notifications carry the reference of whatever they announce. Payment
-- references ("DIR-<uuid>") and invoice numbers ("INV-<uuid>") are 40
-- characters, but notifications.reference_code was VARCHAR(20), so every
-- premium-listing, premium-upgrade and payment notification failed to save
-- and staff were never told. Match the 100-character payment/invoice columns.
-- Widening a VARCHAR is a metadata-only change: no table rewrite, no data loss.
ALTER TABLE notifications ALTER COLUMN reference_code TYPE VARCHAR(100);
