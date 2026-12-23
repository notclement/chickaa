ALTER TABLE trips ADD COLUMN board jsonb NOT NULL DEFAULT '{}'::jsonb;
