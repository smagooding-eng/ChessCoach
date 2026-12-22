-- SAN + classification by ply for game 410311. Read-only.
SELECT json_agg(json_build_array(i, m->>'san', m->>'classification', m->>'explanation') ORDER BY i) FROM games g, jsonb_array_elements(g.review_data::jsonb->'moves') WITH ORDINALITY t(m, i) WHERE g.id = 410311;
