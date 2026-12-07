-- M008: richer delivery addresses (label, building, carrier note, call permission, map pin). Additive only.
ALTER TABLE "addresses"
  ADD COLUMN "label" TEXT,
  ADD COLUMN "building" TEXT,
  ADD COLUMN "delivery_note" TEXT,
  ADD COLUMN "allow_call" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "latitude" DECIMAL(9,6),
  ADD COLUMN "longitude" DECIMAL(9,6);

-- A pin is both coordinates or none, and inside Vietnam's bounding box (incl. islands).
ALTER TABLE "addresses"
  ADD CONSTRAINT "addresses_pin_pair_chk" CHECK (("latitude" IS NULL) = ("longitude" IS NULL)),
  ADD CONSTRAINT "addresses_pin_vn_chk" CHECK (
    "latitude" IS NULL OR ("latitude" BETWEEN 8 AND 24 AND "longitude" BETWEEN 102 AND 118)
  );
