-- The admin's games with a full AI coach review and report, for the Pro demo (usernames NOT exported). Read-only.
WITH me AS (SELECT id FROM users WHERE is_admin ORDER BY created_at LIMIT 1),
c AS (
  SELECT g.id, g.pgn, g.result, g.opening, g.eco, g.time_control, g.white_rating, g.black_rating, g.played_at,
    CASE WHEN lower(g.white_username) = lower(g.username) THEN 'w' ELSE 'b' END AS me_color,
    g.review_data::jsonb AS rd, jsonb_array_length(g.review_data::jsonb->'moves') AS plies,
    (SELECT count(*) FROM jsonb_array_elements(g.review_data::jsonb->'moves') m WHERE m->>'coachStatus' IS DISTINCT FROM 'fallback' AND (jsonb_array_length(coalesce(m->'pros','[]')) + jsonb_array_length(coalesce(m->'cons','[]'))) > 0) AS coached,
    (SELECT count(*) FROM jsonb_array_elements(g.review_data::jsonb->'moves') m WHERE m->>'classification' IN ('mistake','blunder','missed_win','brilliant','great')) AS moments
  FROM games g WHERE g.user_id = (SELECT id FROM me) AND g.review_data IS NOT NULL
    AND jsonb_typeof(g.review_data::jsonb->'gameSummary') = 'object'
)
SELECT json_build_object(
  'statuses', (SELECT json_agg(x) FROM (SELECT m->>'coachStatus' s, count(*) FROM games g, jsonb_array_elements(g.review_data::jsonb->'moves') m WHERE g.user_id = (SELECT id FROM me) AND g.played_at > now() - interval '60 days' GROUP BY 1) x),
  'candidates', (SELECT json_agg(x) FROM (SELECT id, played_at, result, opening, time_control, plies, coached, moments, me_color FROM c WHERE plies BETWEEN 36 AND 100 ORDER BY coached::float / plies DESC, played_at DESC LIMIT 10) x),
  'pick', (SELECT row_to_json(y) FROM (
     SELECT pgn, result, opening, eco, time_control, white_rating, black_rating, me_color, rd FROM c
     WHERE plies BETWEEN 36 AND 100 AND result = 'win' ORDER BY coached::float / plies DESC, moments DESC, played_at DESC LIMIT 1) y));
