-- How many URLs the sitemap lists, by kind. Read-only, no personal data.
SELECT json_build_object(
  'players', (SELECT COUNT(*) FROM public_players WHERE data IS NOT NULL),
  'players_by_games', (SELECT json_agg(x) FROM (SELECT CASE WHEN games >= 50 THEN '50+' WHEN games >= 10 THEN '10-49' ELSE '<10' END b, COUNT(*) n FROM public_players WHERE data IS NOT NULL GROUP BY 1) x),
  'players_created_by_day', (SELECT json_agg(x ORDER BY d) FROM (SELECT to_char(created_at::date,'MM-DD') d, COUNT(*) n FROM public_players WHERE data IS NOT NULL AND created_at > now() - interval '30 days' GROUP BY created_at::date) x),
  'seo_translations', (SELECT COUNT(*) FROM seo_translations),
  'articles', (SELECT COUNT(*) FROM seo_articles WHERE published),
  'traps', (SELECT COUNT(*) FROM chess_traps WHERE NOT archived)
);
