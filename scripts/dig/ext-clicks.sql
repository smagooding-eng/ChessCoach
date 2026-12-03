-- Chrome extension clicks: visits to /cc/... (each click on "Review this game free" opens one). Read-only.
SELECT json_build_object(
  'total_views', (SELECT COUNT(*) FROM page_views WHERE path LIKE '/cc/%'),
  'distinct_visitors', (SELECT COUNT(DISTINCT COALESCE(user_id, visitor_id)) FROM page_views WHERE path LIKE '/cc/%'),
  'signed_in_members', (SELECT COUNT(DISTINCT user_id) FROM page_views WHERE path LIKE '/cc/%' AND user_id IS NOT NULL),
  'first', (SELECT MIN(created_at) FROM page_views WHERE path LIKE '/cc/%'),
  'last', (SELECT MAX(created_at) FROM page_views WHERE path LIKE '/cc/%'),
  'by_day', (SELECT json_agg(x ORDER BY d) FROM (SELECT to_char(created_at::date,'MM-DD') d, COUNT(*) n, COUNT(DISTINCT COALESCE(user_id, visitor_id)) people FROM page_views WHERE path LIKE '/cc/%' AND created_at > now() - interval '30 days' GROUP BY created_at::date) x)
);
