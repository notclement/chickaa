ALTER TABLE "users" ADD COLUMN "referral_rewarded_at" timestamp with time zone;--> statement-breakpoint
-- People invited before v1.10 already got their months at sign-up: don't give them again.
UPDATE "users" SET "referral_rewarded_at" = "created_at" WHERE "referred_by" IS NOT NULL;
