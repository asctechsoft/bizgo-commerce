-- M012: distance behind an automatic shipping fee (ADR-0033). Nullable: manual fees and old orders have none.
ALTER TABLE "orders" ADD COLUMN "shipping_distance_m" INTEGER,
ADD COLUMN "shipping_distance_source" TEXT,
ADD COLUMN "shipping_distance_estimated" BOOLEAN;
