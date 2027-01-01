-- CreateEnum
CREATE TYPE "SupplierPaymentKind" AS ENUM ('PAYMENT', 'ADJUSTMENT');

-- AlterTable
ALTER TABLE "supplier_payments" ADD COLUMN "kind" "SupplierPaymentKind" NOT NULL DEFAULT 'PAYMENT';

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'supplier_balance_adjusted';
