-- FLOW-616: the old addresses that only forwarded to a newer page are gone, so
-- stored links that still use one now point at the page it forwarded to:
-- notification links (the in-app list and its emails), approval request links
-- and the page links of Buttons in saved page layouts. Each rule is anchored,
-- so a record page below an old list address (/clients/<id>) is left alone;
-- they run in order (the cus- id rule before the general one).
DO $$
DECLARE
  rule record;
BEGIN
  FOR rule IN
    SELECT old, new FROM (VALUES
      -- Sales and clients (FLOW-340). An old client id kept its cus- prefix.
      (1, '/clients(\?[^"]*)?', '/sales/network\1'),
      (2, '/(crm|customers)(\?[^"]*)?', '/sales/network\2'),
      (3, '/(crm|customers)/cus-([^/?#"]+)', '/clients/cli-\2'),
      (4, '/(crm|customers)/([^/?#"]+)', '/clients/\2'),
      (5, '/(contracts|sales)(\?[^"]*)?', '/sales/analytics\2'),
      (6, '/sales/reports', '/sales/analytics?view=reports'),
      (7, '/venues', '/sales/network?view=venues'),
      -- Reports moved to Sales › Time Tracking (FLOW-342).
      (8, '/reports(/overview|/operations)?', '/sales/time-tracking'),
      -- Inventory and kitchen (FLOW-291/292).
      (9, '/(inventory/orders|purchasing|inventory/low-stock)', '/inventory/order'),
      (10, '/kitchen/orders', '/inventory/order#kitchen'),
      (11, '/inventory/ingredients', '/kitchen/ingredients'),
      (12, '/inventory/(master|supplies|counts)', '/inventory'),
      (13, '/inventory/sections', '/settings?view=inventory'),
      -- Events › Overview (FLOW-294/349), keeping ?date= and filters.
      (14, '/(events|calendar|day-of)(\?[^"]*)?', '/events/overview\2'),
      -- Settings and imports (FLOW-290/471/472/626).
      (15, '/(settings/imports|imports)', '/settings?view=imports'),
      (16, '/imports/([^/?#"]+)', '/settings/imports/\1'),
      (17, '/settings/fields', '/settings?view=events'),
      (18, '/settings/(inventory-categories|locations)', '/settings?view=inventory'),
      (19, '/settings/(users|permissions)', '/settings?view=staff'),
      (20, '/settings/archived', '/settings?view=history')
    ) AS rules(position, old, new) ORDER BY position
  LOOP
    UPDATE "notifications" SET "link" = regexp_replace("link", '^' || rule.old || '$', rule.new)
      WHERE "link" ~ ('^' || rule.old || '$');
    UPDATE "approval_requests" SET "link" = regexp_replace("link", '^' || rule.old || '$', rule.new)
      WHERE "link" ~ ('^' || rule.old || '$');
    UPDATE "ui_layout"
      SET "layout" = regexp_replace("layout"::text, '"page": "' || rule.old || '"', '"page": "' || rule.new || '"', 'g')::jsonb
      WHERE "layout"::text ~ ('"page": "' || rule.old || '"');
  END LOOP;
END $$;
