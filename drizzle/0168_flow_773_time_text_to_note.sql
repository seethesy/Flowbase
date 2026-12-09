-- FLOW-773: people typed side notes into a role's Time box ("float", "lead
-- server", "1 more bartender needed"). Each role now has its own note, so Time
-- text with no clock time in it moves whole into the note and Time becomes
-- empty (the role then shows its shift's times). Text holding a time ("4PM–8PM",
-- "3:30 pm", "10a", "7–10") stays in Time. The patterns follow readTimes in
-- shared/schedule.ts: a number with am/pm or a/p, a number with minutes, or a
-- bare number beside a dash or "to".
UPDATE "event_staff_slots"
SET "note" = btrim("time_text"), "time_text" = ''
WHERE btrim("time_text") <> ''
  AND "note" = ''
  AND "time_text" !~* '[0-9]{1,2}(:[0-5][0-9])?\s*([ap]\.?\s?m\M|[ap]($|[^a-z]))'
  AND "time_text" !~ '[0-9]{1,2}:[0-5][0-9]'
  AND "time_text" !~* '[0-9]{1,2}\s*([–—-]|to\M)|([–—-]|\mto)\s*[0-9]{1,2}';
