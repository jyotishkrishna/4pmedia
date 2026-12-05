-- Editorial policy: AI-collected news must be approved by an editor before it
-- goes live. Turn off automatic publication for every news source (this
-- reverses the auto_publish = TRUE set by 0031 and 0032). Collection and AI
-- analysis keep running; analyzed stories wait in the AI News Desk queue.
-- Staff can still re-enable auto-publish per source from the dashboard.
UPDATE news_sources
SET auto_publish = FALSE,
    updated_at = NOW()
WHERE auto_publish = TRUE;
