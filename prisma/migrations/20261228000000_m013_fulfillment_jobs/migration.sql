-- M013: partner factories and fulfilment jobs (ADR-0034). Tables only: with no rows the order flow is unchanged.
CREATE TYPE "FulfillmentJobStatus" AS ENUM (
  'QUEUED', 'ACCEPTED', 'STOCK_CONFIRMED', 'PACKING', 'READY_FOR_HANDOVER',
  'HANDED_OVER', 'BLOCKED', 'REJECTED', 'CANCELLED'
);

CREATE TABLE "factories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "factories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "factories_code_key" ON "factories"("code");
ALTER TABLE "factories" ADD CONSTRAINT "factories_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "factory_assignments" (
    "user_id" UUID NOT NULL,
    "factory_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "factory_assignments_pkey" PRIMARY KEY ("user_id")
);
CREATE INDEX "factory_assignments_factory_id_idx" ON "factory_assignments"("factory_id");
ALTER TABLE "factory_assignments" ADD CONSTRAINT "factory_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "factory_assignments" ADD CONSTRAINT "factory_assignments_factory_id_fkey" FOREIGN KEY ("factory_id") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "fulfillment_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "job_code" TEXT NOT NULL,
    "order_id" UUID NOT NULL,
    "factory_id" UUID NOT NULL,
    "status" "FulfillmentJobStatus" NOT NULL DEFAULT 'QUEUED',
    "reason_code" TEXT,
    "note" TEXT,
    "sla_due_at" TIMESTAMPTZ(6),
    "assigned_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "fulfillment_jobs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "fulfillment_jobs_job_code_key" ON "fulfillment_jobs"("job_code");
CREATE INDEX "fulfillment_jobs_factory_id_status_created_at_idx" ON "fulfillment_jobs"("factory_id", "status", "created_at");
CREATE INDEX "fulfillment_jobs_order_id_idx" ON "fulfillment_jobs"("order_id");
-- one ACTIVE job per order: a rejected/cancelled job frees the order for reassignment
CREATE UNIQUE INDEX "fulfillment_jobs_one_active_per_order_idx" ON "fulfillment_jobs"("order_id")
  WHERE "status" IN ('QUEUED', 'ACCEPTED', 'STOCK_CONFIRMED', 'PACKING', 'READY_FOR_HANDOVER', 'BLOCKED');
ALTER TABLE "fulfillment_jobs" ADD CONSTRAINT "fulfillment_jobs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fulfillment_jobs" ADD CONSTRAINT "fulfillment_jobs_factory_id_fkey" FOREIGN KEY ("factory_id") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "fulfillment_job_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "job_id" UUID NOT NULL,
    "from_status" "FulfillmentJobStatus",
    "to_status" "FulfillmentJobStatus" NOT NULL,
    "actor_id" UUID,
    "reason_code" TEXT,
    "note" TEXT,
    "request_id" TEXT,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fulfillment_job_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "fulfillment_job_events_job_id_occurred_at_idx" ON "fulfillment_job_events"("job_id", "occurred_at");
ALTER TABLE "fulfillment_job_events" ADD CONSTRAINT "fulfillment_job_events_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "fulfillment_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER "fulfillment_job_events_append_only_trg"
  BEFORE UPDATE OR DELETE ON "fulfillment_job_events"
  FOR EACH ROW EXECUTE FUNCTION "bizgo_forbid_mutation"();
