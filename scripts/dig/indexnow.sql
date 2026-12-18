SELECT json_build_object('indexnow', (SELECT row_to_json(s) FROM indexnow_state s WHERE id='main'), 'now', now());
