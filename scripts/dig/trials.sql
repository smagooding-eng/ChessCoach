-- The Pro trial funnel, last 30 days (no names/emails). Read-only.
WITH ex AS (SELECT id FROM analytics_excluded_users),
ev AS (SELECT e.* FROM trial_events e WHERE e.created_at > now() - interval '30 days' AND e.user_id NOT IN (SELECT id FROM ex)),
tr AS (
  SELECT u.id, u.created_at AS joined, s.status::text AS status, s.cancel_at_period_end AS cancelling, to_timestamp(s.created) AS sub_at,
    s.current_period_end AS period_end
  FROM users u JOIN stripe.subscriptions s ON s.id = u.stripe_subscription_id
  WHERE to_timestamp(s.created) > now() - interval '45 days' AND u.id NOT IN (SELECT id FROM ex)
)
SELECT json_build_object(
  'events', (SELECT json_agg(x) FROM (SELECT event, source, count(DISTINCT user_id) people, count(*) n FROM ev GROUP BY 1,2 ORDER BY 3 DESC) x),
  'subs', (SELECT json_agg(y ORDER BY y.sub_at DESC) FROM (
     SELECT tr.sub_at, tr.status, tr.cancelling, round(extract(epoch FROM tr.sub_at - tr.joined)/3600.0, 1) AS hours_after_join,
       (SELECT count(*) FROM games g WHERE g.user_id = tr.id) AS games,
       (SELECT count(*) FROM games g WHERE g.user_id = tr.id AND g.review_data IS NOT NULL) AS reviewed,
       (SELECT count(*) FROM games g WHERE g.user_id = tr.id AND g.review_data::text LIKE '%"coach%') AS coach_reviews,
       (SELECT count(DISTINCT day) FROM user_activity_days d WHERE d.user_id = tr.id AND d.day >= tr.sub_at::date) AS active_days_since,
       (SELECT string_agg(DISTINCT e.event || ':' || coalesce(e.source,''), ',') FROM trial_events e WHERE e.user_id = tr.id) AS trail,
       (SELECT array_agg(DISTINCT split_part(pv.path, '?', 1)) FROM pv_people pv WHERE pv.user_id = tr.id AND pv.created_at BETWEEN tr.sub_at AND tr.sub_at + interval '3 days') AS pages_in_trial
     FROM tr) y),
  'signups_30d', (SELECT count(*) FROM users WHERE created_at > now() - interval '30 days'),
  'active_free_7d', (SELECT count(DISTINCT user_id) FROM user_activity_days WHERE day > current_date - 7)
);
