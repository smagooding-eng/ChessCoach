-- Where the AI coach is stored in recent reviews (no names). Read-only.
WITH me AS (SELECT id FROM users WHERE is_admin LIMIT 1)
SELECT json_build_object(
  'with_aiCoach', (SELECT count(*) FROM games WHERE user_id = (SELECT id FROM me) AND review_data::jsonb ? 'aiCoach' AND jsonb_typeof(review_data::jsonb->'aiCoach') = 'object'),
  'aiCoach_keys', (SELECT json_agg(DISTINCT k) FROM games g, jsonb_object_keys(g.review_data::jsonb->'aiCoach') k WHERE g.user_id = (SELECT id FROM me) AND jsonb_typeof(g.review_data::jsonb->'aiCoach') = 'object'),
  'sample', (SELECT review_data::jsonb->'aiCoach' FROM games WHERE user_id = (SELECT id FROM me) AND jsonb_typeof(review_data::jsonb->'aiCoach') = 'object' ORDER BY played_at DESC LIMIT 1),
  'top_keys_recent', (SELECT json_agg(DISTINCT k) FROM (SELECT review_data FROM games WHERE user_id = (SELECT id FROM me) AND review_data IS NOT NULL ORDER BY played_at DESC LIMIT 30) g, jsonb_object_keys(g.review_data::jsonb) k)
);
