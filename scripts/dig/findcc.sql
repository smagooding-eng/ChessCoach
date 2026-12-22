-- Find a game by its moves (Rhh6, d1=Q, Rhg6+, Rh7#) across accounts. No usernames. Read-only.
SELECT json_agg(x) FROM (
  SELECT g.id, g.user_id, u.is_admin, g.played_at, g.result, g.opening, g.time_control, g.white_rating, g.black_rating, g.platform,
    CASE WHEN lower(g.white_username) = lower(g.username) THEN 'w' ELSE 'b' END AS me,
    g.review_data IS NOT NULL AS reviewed, g.review_data::jsonb->>'aiCoach' AS ai,
    jsonb_typeof(g.review_data::jsonb->'gameSummary') AS summary,
    (SELECT count(*) FROM games g2 WHERE g2.user_id = g.user_id AND g2.review_data::jsonb->>'aiCoach' = 'true') AS acct_ai_reviews
  FROM games g LEFT JOIN users u ON u.id = g.user_id
  WHERE g.pgn LIKE '%Rhh6%' AND g.pgn LIKE '%d1=Q%' AND g.pgn LIKE '%Rhg6+%' AND g.pgn LIKE '%Rh7#%'
  ORDER BY g.played_at DESC LIMIT 10) x;
