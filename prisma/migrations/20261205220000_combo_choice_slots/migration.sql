-- AlterTable
ALTER TABLE "public"."combo_items" ADD COLUMN "slot" INTEGER NOT NULL DEFAULT 0;

-- Every existing part was a fixed one: give each its own slot so none of them reads as an alternative to another.
UPDATE "public"."combo_items" ci
SET "slot" = numbered.n
FROM (
    SELECT "id", (ROW_NUMBER() OVER (PARTITION BY "combo_id" ORDER BY "created_at", "id") - 1)::INTEGER AS n
    FROM "public"."combo_items"
) numbered
WHERE ci."id" = numbered."id";
