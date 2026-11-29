ALTER TABLE "users" ADD COLUMN "trips_blocked_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "trips_blocked_reason" text;--> statement-breakpoint
CREATE INDEX "trips_created_by_idx" ON "trips" USING btree ("created_by","created_at");