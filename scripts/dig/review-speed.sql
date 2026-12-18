-- Review job timings, last 3 hours (no names). Read-only.
SELECT json_build_object(
  'now', now(),
  'jobs', (SELECT json_agg(x ORDER BY x.created_at DESC) FROM (
     SELECT j.created_at, j.status, j.type, round(extract(epoch FROM (j.completed_at - j.created_at)))::int AS secs,
       (j.result->>'total')::int AS plies, (j.result->>'progress')::int AS progress,
       (j.result ? 'interim') AS engine_done, u.is_admin AS admin
     FROM background_jobs j LEFT JOIN users u ON u.id = j.user_id
     WHERE j.created_at > now() - interval '3 hours' AND j.type IN ('review', 'bulk_review', 'bulk-review')
     ORDER BY j.created_at DESC LIMIT 40) x),
  'types', (SELECT json_object_agg(type, n) FROM (SELECT type, count(*) n FROM background_jobs WHERE created_at > now() - interval '3 hours' GROUP BY type) t)
);
