ALTER TABLE contact_messages
  ADD COLUMN service_key TEXT
    CHECK (service_key IS NULL OR service_key IN (
      'media_content', 'digital_marketing', 'advertising', 'business_story',
      '4p_tv', 'social_media_promotion', 'research',
      'website_digital_services', 'brand_solutions', 'other'
    )),
  ADD COLUMN budget_range VARCHAR(100),
  ADD COLUMN timeline VARCHAR(100),
  ADD COLUMN assigned_staff_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN follow_up_at DATE,
  ADD COLUMN internal_notes TEXT;

UPDATE contact_messages
SET service_key = CASE lower(subject)
  WHEN 'media & content' THEN 'media_content'
  WHEN 'advertising' THEN 'advertising'
  WHEN 'business story' THEN 'business_story'
  WHEN 'research' THEN 'research'
  WHEN '4p tv' THEN '4p_tv'
  ELSE NULL
END;

CREATE INDEX idx_contact_messages_assignee_follow_up
  ON contact_messages (assigned_staff_id, follow_up_at)
  WHERE assigned_staff_id IS NOT NULL OR follow_up_at IS NOT NULL;
