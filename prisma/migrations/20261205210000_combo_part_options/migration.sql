-- AlterTable
ALTER TABLE "public"."combo_items" ADD COLUMN "variant_id" UUID;
ALTER TABLE "public"."combo_items" ADD COLUMN "add_on_ids" UUID[] DEFAULT ARRAY[]::UUID[];
