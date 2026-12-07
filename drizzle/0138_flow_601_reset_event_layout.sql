-- FLOW-601: replace existing Event page arrangements once; later Admin saves remain.
DELETE FROM "ui_layout" WHERE "page_key" = 'events.detail';
