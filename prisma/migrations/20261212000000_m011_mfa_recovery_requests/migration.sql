-- M011: self-service second-factor recovery requests (ADR-0031).
CREATE TABLE "mfa_recovery_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_hash" BYTEA NOT NULL,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ready_at" TIMESTAMPTZ(6) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "completed_at" TIMESTAMPTZ(6),
    "ip_hash" TEXT,

    CONSTRAINT "mfa_recovery_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mfa_recovery_requests_token_hash_key" ON "mfa_recovery_requests"("token_hash");
CREATE INDEX "mfa_recovery_requests_user_id_idx" ON "mfa_recovery_requests"("user_id");

ALTER TABLE "mfa_recovery_requests" ADD CONSTRAINT "mfa_recovery_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
