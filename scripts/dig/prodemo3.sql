-- Admin accounts: how many full Pro (AI coach) reviews each has (ids only, no names). Read-only.
SELECT json_agg(x ORDER BY x.ai_games DESC) FROM (
  SELECT u.id, u.created_at::date AS joined, u.is_premium_override AS pro_override,
    (SELECT count(*) FROM games g WHERE g.user_id = u.id) AS games,
    (SELECT count(*) FROM games g WHERE g.user_id = u.id AND g.review_data IS NOT NULL) AS reviewed,
    (SELECT count(*) FROM games g WHERE g.user_id = u.id AND jsonb_typeof(g.review_data::jsonb->'gameSummary') = 'object') AS ai_games,
    (SELECT max(g.played_at)::date FROM games g WHERE g.user_id = u.id AND jsonb_typeof(g.review_data::jsonb->'gameSummary') = 'object') AS last_ai_game
  FROM users u WHERE u.is_admin) x;
