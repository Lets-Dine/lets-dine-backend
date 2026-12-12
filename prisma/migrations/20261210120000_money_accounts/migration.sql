-- CreateEnum
CREATE TYPE "MoneyAccountType" AS ENUM ('CASH', 'BANK', 'WALLET');

-- CreateEnum
CREATE TYPE "PaymentMethodKind" AS ENUM ('CASH', 'DYNAMIC_QR', 'STATIC_QR', 'MANUAL');

-- AlterTable
ALTER TABLE "payment_tenders" ADD COLUMN     "account_id" UUID,
ADD COLUMN     "payment_method_config_id" UUID;

-- AlterTable
ALTER TABLE "payment_refunds" ADD COLUMN     "account_id" UUID,
ADD COLUMN     "payment_method_config_id" UUID;

-- CreateTable
CREATE TABLE "money_accounts" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "branch_id" UUID,
    "name" TEXT NOT NULL,
    "type" "MoneyAccountType" NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "money_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_method_configs" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PaymentMethodKind" NOT NULL,
    "account_id" UUID NOT NULL,
    "allow_account_override" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_method_configs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "money_accounts_restaurant_id_type_idx" ON "money_accounts"("restaurant_id", "type");

-- CreateIndex
CREATE INDEX "money_accounts_branch_id_idx" ON "money_accounts"("branch_id");

-- CreateIndex
CREATE INDEX "payment_method_configs_restaurant_id_sort_order_idx" ON "payment_method_configs"("restaurant_id", "sort_order");

-- CreateIndex
CREATE INDEX "payment_method_configs_account_id_idx" ON "payment_method_configs"("account_id");

-- CreateIndex
CREATE INDEX "payment_tenders_account_id_idx" ON "payment_tenders"("account_id");

-- AddForeignKey
ALTER TABLE "money_accounts" ADD CONSTRAINT "money_accounts_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "money_accounts" ADD CONSTRAINT "money_accounts_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_method_configs" ADD CONSTRAINT "payment_method_configs_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_method_configs" ADD CONSTRAINT "payment_method_configs_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "money_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_tenders" ADD CONSTRAINT "payment_tenders_payment_method_config_id_fkey" FOREIGN KEY ("payment_method_config_id") REFERENCES "payment_method_configs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_tenders" ADD CONSTRAINT "payment_tenders_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "money_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_payment_method_config_id_fkey" FOREIGN KEY ("payment_method_config_id") REFERENCES "payment_method_configs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "money_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Every restaurant that exists today gets a drawer and a bank account, and the four payment methods the app always had,
-- routed as before: CASH to the drawer, everything else to the bank. Owners can rename, add and re-route them afterwards.
INSERT INTO "money_accounts" ("id", "restaurant_id", "branch_id", "name", "type", "is_default", "updated_at")
SELECT gen_random_uuid(), r."id", NULL, 'Drawer', 'CASH', true, now() FROM "restaurants" r;

INSERT INTO "money_accounts" ("id", "restaurant_id", "branch_id", "name", "type", "is_default", "updated_at")
SELECT gen_random_uuid(), r."id", NULL, 'Bank', 'BANK', true, now() FROM "restaurants" r;

INSERT INTO "payment_method_configs" ("id", "restaurant_id", "name", "kind", "account_id", "sort_order", "updated_at")
SELECT gen_random_uuid(), a."restaurant_id", 'Cash', 'CASH', a."id", 0, now()
FROM "money_accounts" a WHERE a."type" = 'CASH' AND a."is_default" AND a."branch_id" IS NULL;

INSERT INTO "payment_method_configs" ("id", "restaurant_id", "name", "kind", "account_id", "sort_order", "updated_at")
SELECT gen_random_uuid(), a."restaurant_id", 'Card', 'MANUAL', a."id", 1, now()
FROM "money_accounts" a WHERE a."type" = 'BANK' AND a."is_default" AND a."branch_id" IS NULL;

INSERT INTO "payment_method_configs" ("id", "restaurant_id", "name", "kind", "account_id", "sort_order", "updated_at")
SELECT gen_random_uuid(), a."restaurant_id", 'Static QR', 'STATIC_QR', a."id", 2, now()
FROM "money_accounts" a WHERE a."type" = 'BANK' AND a."is_default" AND a."branch_id" IS NULL;

INSERT INTO "payment_method_configs" ("id", "restaurant_id", "name", "kind", "account_id", "sort_order", "updated_at")
SELECT gen_random_uuid(), a."restaurant_id", 'Fonepay QR', 'DYNAMIC_QR', a."id", 3, now()
FROM "money_accounts" a WHERE a."type" = 'BANK' AND a."is_default" AND a."branch_id" IS NULL;

-- Existing collections and refunds land in the account the legacy method always sent them to. Their configured method
-- is left empty: the legacy method was never precise enough (QR covered both static and Fonepay) to guess one.
UPDATE "payment_tenders" t SET "account_id" = a."id"
FROM "money_accounts" a
WHERE a."restaurant_id" = t."restaurant_id" AND a."branch_id" IS NULL AND a."is_default"
  AND a."type" = (CASE WHEN t."method" = 'CASH' THEN 'CASH' ELSE 'BANK' END)::"MoneyAccountType"
  AND t."account_id" IS NULL;

UPDATE "payment_refunds" r SET "account_id" = a."id"
FROM "money_accounts" a
WHERE a."restaurant_id" = r."restaurant_id" AND a."branch_id" IS NULL AND a."is_default"
  AND a."type" = (CASE WHEN r."method" = 'CASH' THEN 'CASH' ELSE 'BANK' END)::"MoneyAccountType"
  AND r."account_id" IS NULL;
