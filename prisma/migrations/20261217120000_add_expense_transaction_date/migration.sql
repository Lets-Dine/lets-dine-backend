-- Add transaction_date to expenses, backfilling existing rows from created_at
ALTER TABLE "public"."expenses" ADD COLUMN "transaction_date" TIMESTAMP(3);

UPDATE "public"."expenses" SET "transaction_date" = "created_at";

ALTER TABLE "public"."expenses" ALTER COLUMN "transaction_date" SET NOT NULL;
ALTER TABLE "public"."expenses" ALTER COLUMN "transaction_date" SET DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "expenses_branch_id_transaction_date_idx" ON "public"."expenses"("branch_id", "transaction_date");
