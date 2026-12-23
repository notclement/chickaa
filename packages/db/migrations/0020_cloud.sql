CREATE TABLE personal_backup (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 revision uuid NOT NULL,
 data jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE repeat_schedule (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source uuid NOT NULL UNIQUE REFERENCES expenses(id) ON DELETE CASCADE,
 request jsonb NOT NULL,
 dates jsonb NOT NULL,
 due date NOT NULL,
 problem text
);
--> statement-breakpoint
CREATE INDEX schedule_due ON repeat_schedule(due) WHERE problem IS NULL;
