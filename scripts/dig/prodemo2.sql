-- Shape of one Pro-reviewed game's saved review (no usernames). Read-only.
SELECT json_build_object(
  'top_keys', (SELECT json_agg(k) FROM jsonb_object_keys((SELECT review_data::jsonb FROM games WHERE id = 381820)) k),
  'move_keys', (SELECT json_agg(DISTINCT k) FROM jsonb_array_elements((SELECT review_data::jsonb->'moves' FROM games WHERE id = 381820)) m, jsonb_object_keys(m) k),
  'summary', (SELECT review_data::jsonb->'gameSummary' FROM games WHERE id = 381820),
  'sample_moves', (SELECT json_agg(m) FROM (SELECT m FROM jsonb_array_elements((SELECT review_data::jsonb->'moves' FROM games WHERE id = 381820)) m LIMIT 40) x),
  'coach_tables', (SELECT json_agg(table_name) FROM information_schema.tables WHERE table_schema = 'public' AND table_name ~ 'coach|ai_|review')
);
