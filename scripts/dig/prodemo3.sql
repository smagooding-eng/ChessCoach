-- Reviews where the AI coach ran (aiCoach = true), admin account (no names). Read-only.
WITH me AS (SELECT id FROM users WHERE is_admin LIMIT 1),
g AS (SELECT id, played_at, result, opening, time_control, review_data::jsonb rd FROM games WHERE user_id = (SELECT id FROM me) AND review_data IS NOT NULL)
SELECT json_build_object(
  'aiCoach_values', (SELECT json_agg(x) FROM (SELECT rd->'aiCoach' v, count(*) FROM g GROUP BY 1) x),
  'ai_games', (SELECT json_agg(y) FROM (SELECT id, played_at::date d, result, opening, time_control, jsonb_array_length(rd->'moves') plies,
      jsonb_typeof(rd->'gameSummary') summary,
      (SELECT json_object_agg(s, n) FROM (SELECT coalesce(m->>'coachStatus','none') s, count(*) n FROM jsonb_array_elements(rd->'moves') m GROUP BY 1) z) statuses
    FROM g WHERE rd->>'aiCoach' = 'true' ORDER BY played_at DESC LIMIT 12) y)
);
