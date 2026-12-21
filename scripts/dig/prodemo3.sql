-- AI reviews run for the admin account (from the AI usage log) vs. AI reviews still saved. No names. Read-only.
WITH me AS (SELECT id FROM users WHERE is_admin LIMIT 1),
ev AS (SELECT created_at FROM ai_usage_events WHERE user_id = (SELECT id FROM me) AND feature = 'full_game_review'),
runs AS (SELECT date_trunc('minute', created_at) m FROM ev GROUP BY 1)
SELECT json_build_object(
  'review_ai_calls', (SELECT count(*) FROM ev),
  'review_runs_by_month', (SELECT json_object_agg(mo, n) FROM (SELECT to_char(m, 'YYYY-MM') mo, count(*) n FROM runs GROUP BY 1 ORDER BY 1) x),
  'first_last', (SELECT json_build_array(min(created_at), max(created_at)) FROM ev),
  'other_features', (SELECT json_object_agg(feature, n) FROM (SELECT feature, count(*) n FROM ai_usage_events WHERE user_id = (SELECT id FROM me) GROUP BY 1) y),
  'saved_ai_reviews', (SELECT count(*) FROM games WHERE user_id = (SELECT id FROM me) AND review_data::jsonb->>'aiCoach' = 'true'),
  'reviewed_games_updated_recently', (SELECT count(*) FROM games WHERE user_id = (SELECT id FROM me) AND review_data IS NOT NULL AND review_data::jsonb->>'aiCoach' = 'false'),
  'events_table_oldest', (SELECT min(created_at) FROM ai_usage_events)
);
