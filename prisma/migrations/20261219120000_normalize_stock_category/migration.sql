-- Purchases wrote "stock", manual entry wrote "Stock"; one spelling.
UPDATE "expenses" SET category = 'Stock' WHERE lower(trim(category)) = 'stock' AND category <> 'Stock';
