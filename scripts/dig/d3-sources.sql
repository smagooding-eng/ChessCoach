-- Today's 3: where the puzzles in recent sets come from. Read-only, no personal data.
SELECT json_build_object(
  'sets', (SELECT json_agg(x ORDER BY day DESC) FROM (
    SELECT to_char(d.day,'YYYY-MM-DD') AS day, (d.done_at IS NOT NULL) AS done,
      (SELECT json_agg(json_build_object('source', p.source, 'has_game', p.game_id IS NOT NULL,
          'game_exists', EXISTS (SELECT 1 FROM games g WHERE g.id = p.game_id),
          'own_game', EXISTS (SELECT 1 FROM games g WHERE g.id = p.game_id AND g.user_id = d.user_id)))
       FROM puzzles p WHERE p.id = ANY(d.puzzle_ids)) AS puzzles
    FROM daily_three d WHERE d.day >= current_date - 2 ORDER BY d.day DESC LIMIT 25) x)
);
