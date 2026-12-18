-- Why do most new members only come once? Members who joined 3-24 days ago: what they did on
-- their first day, split by whether they came back on a later day. Aggregates only.
WITH c AS (
  SELECT u.id, u.created_at, (u.chesscom_username IS NOT NULL OR u.lichess_username IS NOT NULL) AS linked, u.email_verified
  FROM users u WHERE u.created_at BETWEEN now() - interval '24 days' AND now() - interval '3 days'
), v AS (
  SELECT c.id, pv.path, pv.created_at, (pv.created_at < c.created_at + interval '20 hours') AS day1
  FROM c JOIN page_views pv ON pv.user_id = c.id
), f AS (
  SELECT c.id, c.linked, c.email_verified,
    EXISTS (SELECT 1 FROM v WHERE v.id = c.id AND v.created_at::date > c.created_at::date) AS returned,
    (SELECT COUNT(*) FROM v WHERE v.id = c.id AND v.day1) AS views1,
    (SELECT EXTRACT(EPOCH FROM (MAX(v.created_at) - MIN(v.created_at)))/60 FROM v WHERE v.id = c.id AND v.day1) AS mins1,
    EXISTS (SELECT 1 FROM v WHERE v.id = c.id AND v.day1 AND v.path ~ '^/games/[0-9]') AS review1,
    EXISTS (SELECT 1 FROM v WHERE v.id = c.id AND v.day1 AND v.path LIKE '/daily-three%') AS d3_1,
    EXISTS (SELECT 1 FROM v WHERE v.id = c.id AND v.day1 AND (v.path LIKE '/live%' OR v.path LIKE '/play%' OR v.path LIKE '/lichess%')) AS play1,
    EXISTS (SELECT 1 FROM v WHERE v.id = c.id AND v.day1 AND v.path LIKE '/puzzles%') AS puz1,
    EXISTS (SELECT 1 FROM v WHERE v.id = c.id AND v.day1 AND v.path LIKE '/analysis%') AS ana1,
    EXISTS (SELECT 1 FROM v WHERE v.id = c.id AND v.day1 AND v.path LIKE '/opponents%') AS scout1,
    EXISTS (SELECT 1 FROM v WHERE v.id = c.id AND v.day1 AND v.path LIKE '/learn%') AS learn1,
    EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = c.id) AS push,
    (SELECT COUNT(*) FROM games g WHERE g.user_id = c.id) AS games,
    EXISTS (SELECT 1 FROM live_games lg WHERE (lg.white_user_id = c.id OR lg.black_user_id = c.id) AND lg.started_at < c.created_at + interval '20 hours') AS livegame1,
    (SELECT v.path FROM v WHERE v.id = c.id AND v.day1 ORDER BY v.created_at DESC LIMIT 1) AS lastpath1
  FROM c
)
SELECT json_build_object(
  'cohort', (SELECT COUNT(*) FROM f),
  'by_returned', (SELECT json_agg(x) FROM (
    SELECT returned, COUNT(*) n,
      ROUND(AVG(views1)::numeric,1) views1, ROUND(AVG(mins1)::numeric,1) mins1,
      ROUND(100.0*AVG(linked::int),0) linked, ROUND(100.0*AVG(email_verified::int),0) verified,
      ROUND(100.0*AVG(review1::int),0) review1, ROUND(100.0*AVG(d3_1::int),0) d3_1, ROUND(100.0*AVG(play1::int),0) play1,
      ROUND(100.0*AVG(livegame1::int),0) livegame1, ROUND(100.0*AVG(puz1::int),0) puz1, ROUND(100.0*AVG(ana1::int),0) ana1,
      ROUND(100.0*AVG(scout1::int),0) scout1, ROUND(100.0*AVG(learn1::int),0) learn1, ROUND(100.0*AVG(push::int),0) push,
      ROUND(100.0*AVG((games > 0)::int),0) has_games, PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY games) med_games
    FROM f GROUP BY returned) x),
  'return_rate_if', (SELECT json_build_object(
      'review1', ROUND(100.0*AVG(returned::int) FILTER (WHERE review1),0), 'no_review1', ROUND(100.0*AVG(returned::int) FILTER (WHERE NOT review1),0),
      'livegame1', ROUND(100.0*AVG(returned::int) FILTER (WHERE livegame1),0), 'no_livegame1', ROUND(100.0*AVG(returned::int) FILTER (WHERE NOT livegame1),0),
      'push', ROUND(100.0*AVG(returned::int) FILTER (WHERE push),0), 'no_push', ROUND(100.0*AVG(returned::int) FILTER (WHERE NOT push),0),
      'verified', ROUND(100.0*AVG(returned::int) FILTER (WHERE email_verified),0), 'not_verified', ROUND(100.0*AVG(returned::int) FILTER (WHERE NOT email_verified),0),
      'linked', ROUND(100.0*AVG(returned::int) FILTER (WHERE linked),0), 'not_linked', ROUND(100.0*AVG(returned::int) FILTER (WHERE NOT linked),0),
      'd3_1', ROUND(100.0*AVG(returned::int) FILTER (WHERE d3_1),0)) FROM f),
  'last_page_day1_non_returners', (SELECT json_agg(x) FROM (
    SELECT regexp_replace(regexp_replace(COALESCE(lastpath1,'(none)'), '/[0-9a-f-]{6,}', '/:id', 'g'), '\?.*$', '') p, COUNT(*) n
    FROM f WHERE NOT returned GROUP BY 1 ORDER BY 2 DESC LIMIT 15) x),
  'game_puzzles_now', (SELECT COUNT(*) FROM puzzles WHERE source = 'game'),
  'reminder_emails', (SELECT COUNT(*) FROM f WHERE NOT returned)
);
