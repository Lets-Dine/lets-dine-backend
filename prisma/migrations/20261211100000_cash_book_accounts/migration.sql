-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "account_id" UUID,
ADD COLUMN     "to_account_id" UUID;

-- CreateTable
CREATE TABLE "cash_close_accounts" (
    "id" UUID NOT NULL,
    "cash_close_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "expected" INTEGER NOT NULL,
    "counted" INTEGER NOT NULL,
    "variance" INTEGER NOT NULL,

    CONSTRAINT "cash_close_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expenses_account_id_idx" ON "expenses"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_close_accounts_cash_close_id_account_id_key" ON "cash_close_accounts"("cash_close_id", "account_id");

-- CreateIndex
CREATE INDEX "cash_close_accounts_account_id_idx" ON "cash_close_accounts"("account_id");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "money_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_to_account_id_fkey" FOREIGN KEY ("to_account_id") REFERENCES "money_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_close_accounts" ADD CONSTRAINT "cash_close_accounts_cash_close_id_fkey" FOREIGN KEY ("cash_close_id") REFERENCES "cash_closes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_close_accounts" ADD CONSTRAINT "cash_close_accounts_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "money_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
