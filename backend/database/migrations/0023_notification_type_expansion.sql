ALTER TABLE notifications
  DROP CONSTRAINT notifications_type_check,
  ADD CONSTRAINT notifications_type_check CHECK (type IN (
    'job_application', 'buy_request', 'business_enquiry',
    'contact', 'research', 'status_change',
    'registration', 'listing', 'payment'
  ));
