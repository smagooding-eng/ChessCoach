-- Where new visitors come from, by week (first visit of each visitor), last 10 weeks. Read-only.
WITH first AS (
  SELECT DISTINCT ON (visitor_id) visitor_id, created_at, lower(coalesce(nullif(referrer_host,''), '(direct)')) AS host, lower(coalesce(utm_source,'')) AS utm
  FROM page_views WHERE visitor_id IS NOT NULL AND created_at > now() - interval '70 days'
  ORDER BY visitor_id, created_at
), tagged AS (
  SELECT date_trunc('week', created_at)::date AS wk,
    CASE
      WHEN host ~ 'chatgpt|openai' OR utm ~ 'chatgpt' THEN 'ChatGPT'
      WHEN host ~ 'perplexity' THEN 'Perplexity'
      WHEN host ~ 'claude\.ai' THEN 'Claude'
      WHEN host ~ 'gemini|bard' THEN 'Gemini'
      WHEN host ~ 'copilot' THEN 'Copilot'
      WHEN host ~ 'google' THEN 'Google'
      WHEN host ~ 'bing' THEN 'Bing'
      WHEN host ~ 'duckduckgo' THEN 'DuckDuckGo'
      WHEN host ~ 'yahoo|yandex|brave|ecosia|qwant' THEN 'Other search'
      WHEN host ~ 'reddit' THEN 'Reddit'
      WHEN host ~ 'facebook|fb\.|instagram|threads' OR utm ~ 'ig|instagram|facebook' THEN 'Meta (FB/IG)'
      WHEN host ~ 'youtube|youtu\.be' THEN 'YouTube'
      WHEN host ~ 't\.co$|twitter|x\.com' THEN 'X'
      WHEN host ~ 'tiktok' THEN 'TikTok'
      WHEN host ~ 'chess\.com' THEN 'Chess.com'
      WHEN host ~ 'lichess' THEN 'Lichess'
      WHEN host ~ 'android-app|com\.google\.android' THEN 'Android app'
      WHEN host ~ 'chessscout' THEN '(internal)'
      WHEN host = '(direct)' THEN '(direct)'
      ELSE 'Other: ' || host
    END AS src
  FROM first
)
SELECT json_build_object(
  'weeks', (SELECT json_agg(x ORDER BY x.wk, x.n DESC) FROM (SELECT wk, src, count(*) n FROM tagged GROUP BY 1, 2) x),
  'other_hosts_30d', (SELECT json_agg(y) FROM (SELECT src, count(*) n FROM tagged WHERE src LIKE 'Other:%' AND wk > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 25) y)
);
