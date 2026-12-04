ALTER TABLE "drink_packages" ADD CONSTRAINT "drink_packages_type_check" CHECK ("drink_packages"."type" in ('non_alcoholic', 'alcoholic'));
