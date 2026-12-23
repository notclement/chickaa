CREATE TABLE scan_accounts (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 credits integer NOT NULL DEFAULT 0 CHECK (credits>=0),
 starter boolean NOT NULL DEFAULT false
);
--> statement-breakpoint
CREATE TABLE scan_pool (
 trip_id uuid PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
 revision uuid NOT NULL, allowance integer NOT NULL CHECK(allowance BETWEEN 0 AND 500)
);
--> statement-breakpoint
CREATE TABLE scan_events (
 ref text PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 trip_id uuid REFERENCES trips(id) ON DELETE SET NULL,
 pool_revision uuid, status text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX scan_history ON scan_events(owner_id,created_at);
