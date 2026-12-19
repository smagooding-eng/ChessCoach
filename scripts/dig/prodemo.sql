-- The owner's main account (by id): best Pro-reviewed games for the Pro demo. Usernames NOT exported. Read-only.
WITH c AS (
  SELECT g.id, g.pgn, g.result, g.opening, g.eco, g.time_control, g.white_rating, g.black_rating, g.played_at,
    CASE WHEN lower(g.white_username) = lower(g.username) THEN 'w' ELSE 'b' END AS me_color,
    g.review_data::jsonb AS rd, jsonb_array_length(g.review_data::jsonb->'moves') AS plies,
    (SELECT count(*) FROM jsonb_array_elements(g.review_data::jsonb->'moves') m WHERE m->>'coachStatus' IS DISTINCT FROM 'fallback') AS coached,
    (SELECT count(*) FROM jsonb_array_elements(g.review_data::jsonb->'moves') m WHERE m->>'classification' IN ('mistake','blunder','missed_win','brilliant','great')) AS moments,
    jsonb_array_length(coalesce(g.review_data::jsonb->'gameSummary'->'keyMistakes','[]')) AS key_mistakes
  FROM games g WHERE g.user_id = 'f2357440-bfc7-4df6-bde6-0fb4964d548d' AND g.review_data::jsonb->>'aiCoach' = 'true'
    AND jsonb_typeof(g.review_data::jsonb->'gameSummary') = 'object'
)
SELECT json_build_object(
  'candidates', (SELECT json_agg(x) FROM (SELECT id, played_at::date, result, opening, time_control, plies, coached, moments, key_mistakes, me_color FROM c
     WHERE plies BETWEEN 40 AND 90 AND result = 'win' AND key_mistakes >= 2 ORDER BY coached::float/plies DESC, played_at DESC LIMIT 10) x),
  'picks', (SELECT json_agg(y) FROM (SELECT id, pgn IS NOT NULL has_pgn, result, opening, eco, time_control, white_rating, black_rating, me_color, rd FROM c
     WHERE plies BETWEEN 40 AND 90 AND result = 'win' AND key_mistakes >= 2 AND coached >= plies * 0.9 ORDER BY played_at DESC LIMIT 4) y));
