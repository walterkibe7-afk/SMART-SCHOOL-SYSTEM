-- Track last server modification time for offline-sync conflict detection.
ALTER TABLE registers ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
UPDATE registers SET updated_at = submitted_at;

ALTER TABLE bus_trip_pupils ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
UPDATE bus_trip_pupils SET updated_at = COALESCE(dropped_at, boarded_at, now());
