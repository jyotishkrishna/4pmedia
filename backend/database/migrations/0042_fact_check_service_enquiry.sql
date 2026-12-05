ALTER TABLE contact_messages
  DROP CONSTRAINT IF EXISTS contact_messages_service_key_check;

ALTER TABLE contact_messages
  ADD CONSTRAINT contact_messages_service_key_check
  CHECK (service_key IS NULL OR service_key IN (
    'media_content', 'digital_marketing', 'advertising', 'business_story',
    '4p_tv', 'social_media_promotion', 'fact_check', 'research',
    'website_digital_services', 'brand_solutions', 'other'
  ));
