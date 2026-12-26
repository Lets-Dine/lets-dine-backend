-- AlterTable
ALTER TABLE "order_items" ADD COLUMN "added_by_member_id" UUID;

-- CreateIndex
CREATE INDEX "order_items_added_by_member_id_idx" ON "order_items"("added_by_member_id");
