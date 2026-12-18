SELECT json_build_object('rows', (SELECT json_agg(s) FROM indexnow_state s), 'now', now());
