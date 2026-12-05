ALTER TABLE contact_messages
  ADD COLUMN call_center_category TEXT NOT NULL DEFAULT 'general'
    CHECK (call_center_category IN (
      'general', 'research', 'business_enquiry', 'job_application', 'buy_request', 'other'
    )),
  ADD COLUMN call_center_source TEXT NOT NULL DEFAULT 'website'
    CHECK (call_center_source IN (
      'phone', 'website', 'referral', 'walk_in', 'social_media', 'email', 'other'
    ));
