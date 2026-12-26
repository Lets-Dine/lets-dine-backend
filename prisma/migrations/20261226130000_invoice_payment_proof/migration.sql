-- AlterTable
ALTER TABLE "invoices" ADD COLUMN "payment_proof_url" TEXT,
ADD COLUMN "payment_proof_at" TIMESTAMP(3);
