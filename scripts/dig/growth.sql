-- Totals of members and imported games now and 20/30 days ago. Read-only.
SELECT json_build_object(
  'now', now(),
  'users_now', (SELECT COUNT(*) FROM users),
  'users_20d', (SELECT COUNT(*) FROM users WHERE created_at < now() - interval '20 days'),
  'users_30d', (SELECT COUNT(*) FROM users WHERE created_at < now() - interval '30 days'),
  'games_now', (SELECT COUNT(*) FROM games),
  'games_20d', (SELECT COUNT(*) FROM games WHERE created_at < now() - interval '20 days'),
  'games_30d', (SELECT COUNT(*) FROM games WHERE created_at < now() - interval '30 days'),
  'reviewed_now', (SELECT COUNT(*) FROM games WHERE review_data IS NOT NULL),
  'daily', (SELECT json_agg(x ORDER BY d) FROM (
     SELECT d::date AS d,
       (SELECT COUNT(*) FROM users WHERE created_at < d + interval '1 day') AS users,
       (SELECT COUNT(*) FROM games WHERE created_at < d + interval '1 day') AS games
     FROM generate_series((now() - interval '24 days')::date, now()::date, interval '1 day') d) x)
);
