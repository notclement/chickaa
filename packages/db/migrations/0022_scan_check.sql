CREATE TABLE scan_check (
 version text PRIMARY KEY, result text NOT NULL, checked_at timestamptz NOT NULL DEFAULT now()
);
