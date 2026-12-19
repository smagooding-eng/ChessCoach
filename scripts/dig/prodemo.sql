-- One of the admin's Pro-reviewed games for the Pro demo (usernames are NOT exported). Read-only.
WITH me AS (SELECT id FROM users WHERE is_admin ORDER BY created_at LIMIT 1),
c AS (
  SELECT g.id, g.pgn, g.result, g.opening, g.eco, g.time_control, g.white_rating, g.black_rating, g.played_at,
    CASE WHEN lower(g.white_username) = lower(g.username) THEN 'w' ELSE 'b' END AS me_color,
    g.review_data::jsonb AS rd,
    jsonb_array_length(g.review_data::jsonb->'moves') AS plies,
    (SELECT count(*) FROM jsonb_array_elements(g.review_data::jsonb->'moves') m WHERE coalesce(m->>'coachTake','') <> '') AS coached
  FROM games g WHERE g.user_id = (SELECT id FROM me) AND g.review_data IS NOT NULL
    AND g.review_data::jsonb ? 'gameSummary' AND g.review_data::jsonb->'gameSummary' IS NOT NULL
)
SELECT json_build_object('candidates', (SELECT json_agg(x) FROM (
  SELECT id, played_at, result, opening, time_control, plies, coached, me_color FROM c WHERE plies BETWEEN 40 AND 90 ORDER BY coached DESC, played_at DESC LIMIT 8) x),
  'pick', (SELECT row_to_json(y) FROM (
  SELECT pgn, result, opening, eco, time_control, white_rating, black_rating, me_color, rd FROM c
  WHERE plies BETWEEN 40 AND 90 AND coached >= plies * 0.8 AND result IS NOT NULL ORDER BY played_at DESC LIMIT 1) y));
