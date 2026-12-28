-- The fixed places where a route's bus stops, in order. The pin is missing until the transport office adds it.
CREATE TABLE route_stops (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    route_id text NOT NULL,
    name text NOT NULL,
    lat double precision,
    lng double precision,
    -- One family's own gate. Other parents never see it.
    private boolean NOT NULL DEFAULT false,
    position integer NOT NULL,
    CHECK ((lat IS NULL) = (lng IS NULL))
);
CREATE UNIQUE INDEX route_stops_name ON route_stops (route_id, lower(name));

-- Until now a route only listed the names of its stops.
INSERT INTO route_stops (route_id, name, position)
SELECT r.id::text, left(trim(s.name), 100), s.n
FROM records r,
    jsonb_array_elements_text(CASE jsonb_typeof(r.data->'stops') WHEN 'array' THEN r.data->'stops' ELSE '[]' END)
        WITH ORDINALITY AS s (name, n)
WHERE r.kind = 'routes' AND trim(s.name) <> ''
ON CONFLICT DO NOTHING;
UPDATE records SET data = data - 'stops' WHERE kind = 'routes';

ALTER TABLE students
    -- Where the pupil lives, if the office recorded it.
    ADD COLUMN home_lat double precision,
    ADD COLUMN home_lng double precision,
    ADD COLUMN home_landmark text NOT NULL DEFAULT '',
    -- A stop in use cannot be removed. No evening stop means the same one.
    ADD COLUMN stop_id uuid REFERENCES route_stops,
    ADD COLUMN evening_stop_id uuid REFERENCES route_stops,
    -- This term's bus charge, apart from term_fee, which is replaced when a grade's fee changes.
    -- Pupils already on a route are first charged when the next term starts.
    ADD COLUMN transport_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (transport_fee >= 0),
    ADD CONSTRAINT home_whole CHECK ((home_lat IS NULL) = (home_lng IS NULL));

-- A parent asks for a stop, for one child or several together.
CREATE TABLE transport_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    route_id text NOT NULL,
    stop_id uuid REFERENCES route_stops ON DELETE SET NULL,
    evening_stop_id uuid REFERENCES route_stops ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Declined', 'Cancelled')),
    reason text NOT NULL DEFAULT '',
    requested_by text NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT now(),
    decided_at timestamptz
);
CREATE TABLE transport_request_pupils (
    request_id uuid NOT NULL REFERENCES transport_requests ON DELETE CASCADE,
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    PRIMARY KEY (request_id, student_id)
);
