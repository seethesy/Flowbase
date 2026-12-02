-- FLOW-443: every event with live proposals gets one Active proposal: a signed
-- (Closed) one first, else the most recently created one that isn't Lost, else
-- the most recently created.
UPDATE "proposals" p SET "active" = true
FROM (
  SELECT DISTINCT ON ("event_id") "id"
  FROM "proposals"
  WHERE "archived_at" IS NULL
  ORDER BY "event_id", ("stage" = 'closed') DESC, ("stage" <> 'lost') DESC, "created_at" DESC, "id" DESC
) chosen
WHERE p."id" = chosen."id";
