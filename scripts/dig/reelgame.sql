-- Key moves and summary shape of one reviewed game (410290). No usernames. Read-only.
SELECT json_build_object(
  'keys', (SELECT json_agg(k) FROM jsonb_object_keys(g.review_data::jsonb) k),
  'movekeys', (SELECT json_agg(k) FROM jsonb_object_keys(g.review_data::jsonb->'moves'->0) k),
  'summarykeys', (SELECT json_agg(k) FROM jsonb_object_keys(g.review_data::jsonb->'gameSummary') k),
  'bad', (SELECT json_agg(json_build_object('i', i, 'm', m - 'pv' - 'bestLine' - 'coach' - 'aiExplanation')) FROM jsonb_array_elements(g.review_data::jsonb->'moves') WITH ORDINALITY AS t(m, i)
          WHERE m->>'classification' IN ('blunder','mistake','brilliant','great','missed_win','miss') OR m->>'quality' IN ('blunder','mistake','brilliant','great'))
) FROM games g WHERE g.id = 410290;
