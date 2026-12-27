-- AlterTable
ALTER TABLE "orders" ADD COLUMN "created_by_name" TEXT;

-- Backfill: a staff-placed order's first line carries the member who rang it in. Only the first line counts:
-- a diner's order that staff added to later still belongs to the diner.
UPDATE "orders" o
SET "created_by" = COALESCE(o."created_by", m."user_id"),
    "created_by_name" = u."name"
FROM (
  SELECT DISTINCT ON (oi."order_id") oi."order_id", oi."added_by_member_id"
  FROM "order_items" oi
  ORDER BY oi."order_id", oi."created_at", oi."id"
) first_line
JOIN "restaurant_members" m ON m."id" = first_line."added_by_member_id"
JOIN "users" u ON u."id" = m."user_id"
WHERE o."id" = first_line."order_id" AND o."created_by_name" IS NULL;
