-- AlterTable
ALTER TABLE "payment_tenders" ADD COLUMN "method_name" TEXT;
ALTER TABLE "payment_refunds" ADD COLUMN "method_name" TEXT;

-- Deleting a payment method now clears the link on its collections instead of being refused; the name stays on each row.
ALTER TABLE "payment_tenders" DROP CONSTRAINT "payment_tenders_payment_method_config_id_fkey";
ALTER TABLE "payment_tenders" ADD CONSTRAINT "payment_tenders_payment_method_config_id_fkey" FOREIGN KEY ("payment_method_config_id") REFERENCES "payment_method_configs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_refunds" DROP CONSTRAINT "payment_refunds_payment_method_config_id_fkey";
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_payment_method_config_id_fkey" FOREIGN KEY ("payment_method_config_id") REFERENCES "payment_method_configs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
