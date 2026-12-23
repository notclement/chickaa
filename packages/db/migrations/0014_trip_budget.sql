ALTER TABLE "trips" ADD COLUMN "budget" bigint CHECK ("budget" > 0);
