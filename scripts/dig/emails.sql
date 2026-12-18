-- Emails sent in the last 7 days: by template and hour (New York), who received them. Aggregates only.
SELECT json_build_object(
  'by_day', (SELECT json_agg(x ORDER BY d) FROM (SELECT to_char((sent_at AT TIME ZONE 'America/New_York')::date,'MM-DD') d, COUNT(*) n FROM email_tracking WHERE sent_at > now() - interval '7 days' GROUP BY 1) x),
  'by_template_7d', (SELECT json_agg(x ORDER BY n DESC) FROM (SELECT kind || ':' || COALESCE(template, '-') t, COUNT(*) n, SUM(batch_size) recipients,
      COUNT(*) FILTER (WHERE opened_at IS NOT NULL) opened, COUNT(*) FILTER (WHERE clicked_at IS NOT NULL) clicked FROM email_tracking WHERE sent_at > now() - interval '7 days' GROUP BY 1) x),
  'by_hour_today', (SELECT json_agg(x ORDER BY h) FROM (SELECT extract(hour FROM sent_at AT TIME ZONE 'America/New_York')::int h, COALESCE(template, kind) t, COUNT(*) n FROM email_tracking WHERE sent_at > now() - interval '30 hours' GROUP BY 1,2) x),
  'recipients_7d', (SELECT json_build_object(
      'total', COUNT(*),
      'to_members_active_last_2d', COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM page_views pv WHERE pv.user_id = e.user_id AND pv.created_at > e.sent_at - interval '2 days' AND pv.created_at < e.sent_at)),
      'to_members_never_opened_any', COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM email_tracking e2 WHERE e2.user_id = e.user_id AND e2.opened_at IS NOT NULL)),
      'to_members_with_3plus_unopened', COUNT(*) FILTER (WHERE (SELECT COUNT(*) FROM email_tracking e3 WHERE e3.user_id = e.user_id AND e3.sent_at < e.sent_at AND e3.opened_at IS NULL) >= 3),
      'distinct_people', COUNT(DISTINCT user_id)) FROM email_tracking e WHERE sent_at > now() - interval '7 days')
);
