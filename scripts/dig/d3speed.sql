-- Today's 3: how big the tables are and how long its queries take (read-only; EXPLAIN ANALYZE runs SELECTs only).
\pset format unaligned
\pset tuples_only on
SELECT 'puzzles by source: ' || string_agg(source || '=' || n, ', ') FROM (SELECT source, count(*) n FROM puzzles GROUP BY 1) x;
SELECT 'puzzle indexes: ' || string_agg(indexdef, ' | ') FROM pg_indexes WHERE tablename IN ('puzzles','puzzle_attempts');
SELECT 'daily_three rows today: ' || count(*) FROM daily_three WHERE day = current_date;
EXPLAIN (ANALYZE, FORMAT TEXT) SELECT p.id FROM puzzles p WHERE p.source <> 'game' AND NOT p.archived AND p.rating BETWEEN 1000 AND 1400
  AND NOT EXISTS (SELECT 1 FROM puzzle_attempts a WHERE a.user_id = (SELECT user_id FROM daily_three ORDER BY day DESC LIMIT 1) AND a.puzzle_id = p.id)
  ORDER BY md5(p.id::text || '2026-12-19' || 'x') LIMIT 3;
EXPLAIN (ANALYZE, FORMAT TEXT) SELECT p.id FROM puzzles p JOIN games g ON g.id = p.game_id
  WHERE g.user_id = (SELECT user_id FROM daily_three ORDER BY day DESC LIMIT 1) AND p.source = 'game' AND NOT p.archived
  AND NOT EXISTS (SELECT 1 FROM puzzle_attempts a WHERE a.user_id = g.user_id AND a.puzzle_id = p.id AND a.solved)
  ORDER BY g.played_at DESC NULLS LAST, p.id LIMIT 3;
EXPLAIN (ANALYZE, FORMAT TEXT) SELECT COALESCE(MAX(GREATEST(white_rating, black_rating)), 1200) FROM games WHERE user_id = (SELECT user_id FROM daily_three ORDER BY day DESC LIMIT 1);
EXPLAIN (ANALYZE, FORMAT TEXT) SELECT COUNT(*) FROM puzzles p JOIN games g ON g.id = p.game_id WHERE g.user_id = (SELECT user_id FROM daily_three ORDER BY day DESC LIMIT 1) AND p.source = 'game' AND NOT p.archived;
