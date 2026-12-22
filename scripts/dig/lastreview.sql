-- The owner's most recently reviewed games (main account, by id). No usernames. Read-only.
SELECT json_agg(x) FROM (
  SELECT j.created_at, j.status, g.id, g.played_at::date AS played, g.result, g.opening, g.time_control, g.white_rating, g.black_rating,
    CASE WHEN lower(g.white_username) = lower(g.username) THEN 'w' ELSE 'b' END AS me,
    jsonb_array_length(g.review_data::jsonb->'moves') AS plies, g.review_data::jsonb->>'aiCoach' AS ai,
    jsonb_typeof(g.review_data::jsonb->'gameSummary') AS summary,
    g.review_data::jsonb->'whiteAccuracy' AS wa, g.review_data::jsonb->'blackAccuracy' AS ba
  FROM background_jobs j JOIN games g ON g.id::text = j.target_username
  WHERE j.user_id = 'f2357440-bfc7-4df6-bde6-0fb4964d548d' AND j.type = 'review'
  ORDER BY j.created_at DESC LIMIT 8) x;
