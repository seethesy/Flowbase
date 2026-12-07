-- FLOW-606: Planning is gone, and so is its "Planning needs regeneration" notification.
DELETE FROM "sms_outbox" WHERE "notification_id" IN (SELECT "id" FROM "notifications" WHERE "type" = 'planning_stale');--> statement-breakpoint
DELETE FROM "notification_preferences" WHERE "type" = 'planning_stale';--> statement-breakpoint
DELETE FROM "notifications" WHERE "type" = 'planning_stale';--> statement-breakpoint
UPDATE "settings" SET "value" = jsonb_set("value", '{urgentNotificationTypes}', COALESCE((SELECT jsonb_agg(item.value) FROM jsonb_array_elements_text("value"->'urgentNotificationTypes') AS item(value) WHERE item.value <> 'planning_stale'), '[]'::jsonb)) WHERE "key" = 'defaults' AND jsonb_typeof("value"->'urgentNotificationTypes') = 'array';
