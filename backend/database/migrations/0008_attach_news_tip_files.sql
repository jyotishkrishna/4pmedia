ALTER TABLE contact_messages
  ADD COLUMN attachment_file_id UUID REFERENCES files(id) ON DELETE SET NULL;
