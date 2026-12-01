-- FLOW-393: seed the nine built-in roles with today's keys and labels, so every
-- user, permission cell, sidebar setting and approval keeps its role.
INSERT INTO "roles" ("key", "label", "built_in", "based_on", "sort_order") VALUES
  ('admin', 'Admin', true, 'admin', 0),
  ('technical', 'Technical', true, 'technical', 1),
  ('sales_manager', 'Sales Manager', true, 'sales_manager', 2),
  ('salesperson', 'Salesperson', true, 'salesperson', 3),
  ('kitchen_lead', 'Kitchen Lead', true, 'kitchen_lead', 4),
  ('kitchen_staff', 'Kitchen Staff', true, 'kitchen_staff', 5),
  ('staff', 'Staff', true, 'staff', 6),
  ('part_time_staff', 'Part Time Staff', true, 'part_time_staff', 7),
  ('marketing', 'Marketing', true, 'marketing', 8)
ON CONFLICT ("key") DO NOTHING;
