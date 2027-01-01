-- Money a supplier knocked off a delivery's price; stock_lots.cost stays the net amount paid.
ALTER TABLE "public"."stock_lots" ADD COLUMN "discount" INTEGER NOT NULL DEFAULT 0;
