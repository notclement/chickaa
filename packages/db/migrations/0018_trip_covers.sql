CREATE TABLE trip_covers(trip_id uuid PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,image bytea NOT NULL,mime text NOT NULL,version uuid NOT NULL);
