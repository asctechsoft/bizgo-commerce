-- M005 staff accounts: temporary passwords force a password change on first login (ADR-0019)
ALTER TABLE "users" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false;
