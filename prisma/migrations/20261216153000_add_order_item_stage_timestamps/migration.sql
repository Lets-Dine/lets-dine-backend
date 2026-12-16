-- AlterTable
ALTER TABLE "public"."order_items"
ADD COLUMN "preparing_at" TIMESTAMP(3),
ADD COLUMN "ready_at" TIMESTAMP(3),
ADD COLUMN "served_at" TIMESTAMP(3);
