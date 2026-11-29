-- AlterTable
ALTER TABLE "public"."feedback" ALTER COLUMN "restaurant_id" DROP NOT NULL,
ALTER COLUMN "sender_id" DROP NOT NULL,
ALTER COLUMN "sender_role" DROP NOT NULL;
