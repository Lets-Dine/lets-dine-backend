ALTER TABLE "expenses" ADD COLUMN "stock_lot_id" UUID;
CREATE UNIQUE INDEX "expenses_stock_lot_id_key" ON "expenses"("stock_lot_id");
