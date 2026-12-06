-- CreateEnum
CREATE TYPE "public"."DishKind" AS ENUM ('SINGLE', 'COMBO');

-- AlterTable
ALTER TABLE "public"."dishes" ADD COLUMN "kind" "public"."DishKind" NOT NULL DEFAULT 'SINGLE';
ALTER TABLE "public"."order_items" ADD COLUMN "combo_snapshot" JSONB;
ALTER TABLE "public"."kitchen_tickets" ADD COLUMN "ready_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "public"."combo_items" (
    "id" UUID NOT NULL,
    "combo_id" UUID NOT NULL,
    "component_dish_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "combo_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "combo_items_combo_id_component_dish_id_key" ON "public"."combo_items"("combo_id", "component_dish_id");
CREATE INDEX "combo_items_component_dish_id_idx" ON "public"."combo_items"("component_dish_id");

-- AddForeignKey
ALTER TABLE "public"."combo_items" ADD CONSTRAINT "combo_items_combo_id_fkey" FOREIGN KEY ("combo_id") REFERENCES "public"."dishes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."combo_items" ADD CONSTRAINT "combo_items_component_dish_id_fkey" FOREIGN KEY ("component_dish_id") REFERENCES "public"."dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
