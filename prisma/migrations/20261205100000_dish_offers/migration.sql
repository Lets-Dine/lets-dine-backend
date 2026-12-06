-- CreateTable
CREATE TABLE "public"."dish_offers" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "dish_id" UUID,
    "category_id" UUID,
    "percent_off" INTEGER NOT NULL,
    "days" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "start_minute" INTEGER NOT NULL DEFAULT 0,
    "end_minute" INTEGER NOT NULL DEFAULT 1440,
    "starts_on" DATE,
    "ends_on" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "dish_offers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dish_offers_branch_id_is_active_idx" ON "public"."dish_offers"("branch_id", "is_active");
