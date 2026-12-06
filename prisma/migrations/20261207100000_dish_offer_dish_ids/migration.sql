-- AlterTable
ALTER TABLE "public"."dish_offers" ADD COLUMN "dish_ids" UUID[] DEFAULT ARRAY[]::UUID[];

UPDATE "public"."dish_offers" SET "dish_ids" = ARRAY["dish_id"] WHERE "dish_id" IS NOT NULL;

ALTER TABLE "public"."dish_offers" DROP COLUMN "dish_id";
