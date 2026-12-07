-- ADR-0020: optional "original price" per price rule, shown struck through on the storefront.
-- Display only: carts, quotes and orders always use unit_price_vnd.
ALTER TABLE "price_rules" ADD COLUMN "compare_at_vnd" BIGINT;
ALTER TABLE "price_rules"
  ADD CONSTRAINT "price_rules_compare_at_ck" CHECK ("compare_at_vnd" IS NULL OR "compare_at_vnd" > "unit_price_vnd");
