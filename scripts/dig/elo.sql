-- Are Scout ratings moving? Live games of the last 3 days, before/after ratings. Read-only.
SELECT json_build_object(
  'by_kind', (SELECT json_agg(x) FROM (
     SELECT mode, (white_user_id IS NOT NULL AND black_user_id IS NOT NULL) AS two_members,
       count(*) AS games,
       count(*) FILTER (WHERE white_rating_after IS NOT NULL OR black_rating_after IS NOT NULL) AS rated,
       count(*) FILTER (WHERE (white_rating_after IS NOT NULL AND round(white_rating_after) <> round(white_rating_before))
                           OR (black_rating_after IS NOT NULL AND round(black_rating_after) <> round(black_rating_before))) AS moved,
       max(finished_at) AS last
     FROM live_games WHERE finished_at > now() - interval '3 days' GROUP BY 1,2 ORDER BY 1,2) x),
  'recent_member_games', (SELECT json_agg(y) FROM (
     SELECT finished_at, mode, time_control, result, termination,
       round(white_rating_before) wb, round(white_rating_after) wa, round(black_rating_before) bb, round(black_rating_after) ba
     FROM live_games WHERE white_user_id IS NOT NULL AND black_user_id IS NOT NULL
     ORDER BY finished_at DESC LIMIT 15) y),
  'ratings_updated_24h', (SELECT count(*) FROM user_live_ratings WHERE updated_at > now() - interval '24 hours'),
  'ratings_total', (SELECT count(*) FROM user_live_ratings),
  'played_gt0', (SELECT count(*) FROM user_live_ratings WHERE games_played > 0)
);
