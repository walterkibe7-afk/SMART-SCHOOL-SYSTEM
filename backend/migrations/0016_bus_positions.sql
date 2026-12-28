-- Where a bus went, one point every 30 seconds, for questions afterwards. Kept for 30 days.
-- Where it is now is in Redis.
CREATE TABLE bus_positions (
    trip_id uuid NOT NULL REFERENCES bus_trips ON DELETE CASCADE,
    at timestamptz NOT NULL DEFAULT now(),
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    PRIMARY KEY (trip_id, at)
);
CREATE INDEX bus_positions_at ON bus_positions (at);
