-- Accounts with the most full Pro (AI coach) reviews: ids and counts only. Read-only.
SELECT json_agg(x) FROM (
  SELECT g.user_id, count(*) AS ai_reviews, max(g.played_at)::date AS last,
    (SELECT u.is_admin FROM users u WHERE u.id = g.user_id) AS admin,
    (SELECT md5(lower(u.email)) FROM users u WHERE u.id = g.user_id) AS email_md5
  FROM games g WHERE g.review_data IS NOT NULL AND g.review_data::jsonb->>'aiCoach' = 'true'
  GROUP BY g.user_id ORDER BY 2 DESC LIMIT 6) x;
