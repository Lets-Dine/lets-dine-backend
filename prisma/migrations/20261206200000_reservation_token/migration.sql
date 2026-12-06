-- AlterTable: add the column nullable first so existing rows can be backfilled.
ALTER TABLE "reservations" ADD COLUMN "token" TEXT;

-- Existing requests get a random secret link too.
UPDATE "reservations" SET "token" = gen_random_uuid()::text WHERE "token" IS NULL;

ALTER TABLE "reservations" ALTER COLUMN "token" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "reservations_token_key" ON "reservations"("token");
