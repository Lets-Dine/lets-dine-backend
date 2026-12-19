ALTER TABLE "expenses" ADD COLUMN "supplier_return_id" UUID;
CREATE UNIQUE INDEX "expenses_supplier_return_id_key" ON "expenses"("supplier_return_id");
