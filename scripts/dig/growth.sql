-- Growth since Nov 6, 2026: daily sign-ups, games imported, page views, visitors. Counts only. Read-only.
WITH d AS (SELECT generate_series(date '2026-11-06', current_date, interval '1 day')::date AS day)
SELECT json_build_object(
  'users_before', (SELECT count(*) FROM users WHERE created_at < '2026-11-06'),
  'users_now', (SELECT count(*) FROM users),
  'games_before', (SELECT count(*) FROM games WHERE created_at < '2026-11-06'),
  'games_now', (SELECT count(*) FROM games),
  'reviewed_now', (SELECT count(*) FROM games WHERE review_data IS NOT NULL),
  'ai_reviews_now', (SELECT count(*) FROM games WHERE review_data::jsonb->>'aiCoach' = 'true'),
  'pv_first', (SELECT min(created_at) FROM page_views),
  'pv_before', (SELECT count(*) FROM page_views WHERE created_at < '2026-11-06'),
  'days', (SELECT json_agg(json_build_array(d.day,
      (SELECT count(*) FROM users u WHERE u.created_at::date = d.day),
      (SELECT count(*) FROM games g WHERE g.created_at::date = d.day),
      (SELECT count(*) FROM page_views p WHERE p.created_at >= d.day AND p.created_at < d.day + 1),
      (SELECT count(DISTINCT p.visitor_id) FROM page_views p WHERE p.created_at >= d.day AND p.created_at < d.day + 1)
    ) ORDER BY d.day) FROM d)
);
