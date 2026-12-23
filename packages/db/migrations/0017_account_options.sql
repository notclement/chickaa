CREATE TABLE linked_logins (
 provider text NOT NULL, subject text NOT NULL, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 PRIMARY KEY(provider,subject), UNIQUE(provider,user_id)
);
--> statement-breakpoint
CREATE TABLE push_keys(id integer PRIMARY KEY, public_key text NOT NULL, private_key text NOT NULL);
--> statement-breakpoint
CREATE TABLE push_devices(endpoint text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, keys jsonb NOT NULL);
--> statement-breakpoint
CREATE INDEX push_devices_member ON push_devices(user_id);
