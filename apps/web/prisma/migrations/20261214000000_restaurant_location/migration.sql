-- T1500: the restaurant's location (full address and/or a pin), private like address_line. Additive and nullable.
ALTER TABLE "restaurant" ADD COLUMN     "address_line2" TEXT,
ADD COLUMN     "latitude" DECIMAL(9,6),
ADD COLUMN     "longitude" DECIMAL(9,6),
ADD COLUMN     "zip_code" TEXT;

-- T1500: the booked shift's end on BOOKING grants, so the location window (until 24 h after the shift) is exact.
-- Older grants keep NULL; revealLocation derives the end from expires_at for them.
ALTER TABLE "contact_grant" ADD COLUMN     "shift_end_at" TIMESTAMPTZ(3);
