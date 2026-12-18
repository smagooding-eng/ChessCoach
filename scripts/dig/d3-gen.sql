-- Why aren't game puzzles being made? Read-only, no personal data.
SELECT json_build_object(
  'game_puzzles_total', (SELECT COUNT(*) FROM puzzles WHERE source = 'game'),
  'game_puzzles_archived', (SELECT COUNT(*) FROM puzzles WHERE source = 'game' AND archived),
  'game_puzzles_by_week', (SELECT json_agg(x) FROM (SELECT to_char(date_trunc('week', g.played_at),'YYYY-MM-DD') wk, COUNT(*) n FROM puzzles p JOIN games g ON g.id = p.game_id WHERE p.source='game' GROUP BY 1 ORDER BY 1 DESC LIMIT 8) x),
  'game_puzzles_no_game', (SELECT COUNT(*) FROM puzzles p WHERE p.source='game' AND NOT EXISTS (SELECT 1 FROM games g WHERE g.id = p.game_id)),
  'max_id_game', (SELECT MAX(id) FROM puzzles WHERE source='game'),
  'max_id_all', (SELECT MAX(id) FROM puzzles),
  'sample_review_move', (SELECT json_build_object('keys', (SELECT json_agg(k) FROM json_object_keys((CASE WHEN json_typeof(review_data::json)='array' THEN review_data::json->0 ELSE review_data::json->'moves'->0 END)) k))
       FROM games WHERE review_data IS NOT NULL ORDER BY id DESC LIMIT 1),
  'users_with_game_puzzles', (SELECT COUNT(DISTINCT g.user_id) FROM puzzles p JOIN games g ON g.id = p.game_id WHERE p.source='game' AND NOT p.archived)
);
