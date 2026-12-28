-- What a parent said when signing up, for an Admin to check. Gone when the sign-up is rejected.
CREATE TABLE parent_signups (
    user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    relationship text NOT NULL CHECK (relationship IN ('Mother', 'Father', 'Guardian')),
    admission_numbers text[] NOT NULL
);

-- From a parent to the teacher in charge of the child's class when it was sent, and nobody else.
CREATE TABLE parent_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    guardian_id uuid NOT NULL REFERENCES guardians ON DELETE CASCADE,
    teacher_id uuid NOT NULL REFERENCES teachers ON DELETE CASCADE,
    body text NOT NULL,
    sent_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz
);

-- Money received. A payment without a student is waiting to be matched.
CREATE TABLE payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_code text NOT NULL UNIQUE,
    account_number text NOT NULL,
    payer_name text NOT NULL DEFAULT '',
    payer_phone text NOT NULL DEFAULT '',
    amount numeric(12, 2) NOT NULL CHECK (amount > 0),
    method text NOT NULL CHECK (method IN ('M-Pesa Paybill', 'Bank Transfer', 'Cash')),
    paid_at timestamptz NOT NULL DEFAULT now(),
    student_id uuid REFERENCES students
);

-- A CAT or an exam in one subject. An empty stream means the whole grade sits it.
CREATE TABLE exams (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('CAT', 'Exam')),
    subject text NOT NULL,
    grade integer NOT NULL CHECK (grade BETWEEN 1 AND 6),
    stream text NOT NULL DEFAULT '',
    date date NOT NULL,
    time text NOT NULL,
    venue text NOT NULL DEFAULT '',
    term text NOT NULL
);

-- A mark that has not been entered has no row.
CREATE TABLE exam_marks (
    exam_id uuid NOT NULL REFERENCES exams ON DELETE CASCADE,
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    score numeric(4, 1) NOT NULL CHECK (score BETWEEN 0 AND 100),
    entered_by text NOT NULL,
    entered_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (exam_id, student_id)
);

-- The bus and route are copied, so later changes do not rewrite history.
CREATE TABLE bus_trips (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    date date NOT NULL,
    shift text NOT NULL CHECK (shift IN ('Morning', 'Evening')),
    bus_id text NOT NULL,
    route_id text NOT NULL,
    reg_number text NOT NULL,
    route_name text NOT NULL,
    driver_name text NOT NULL,
    note text NOT NULL DEFAULT '',
    started_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz,
    UNIQUE (date, route_id, shift)
);

CREATE TABLE bus_trip_pupils (
    trip_id uuid NOT NULL REFERENCES bus_trips ON DELETE CASCADE,
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    status text NOT NULL DEFAULT 'Waiting' CHECK (status IN ('Waiting', 'On bus', 'Dropped off', 'Not riding')),
    boarded_at timestamptz,
    dropped_at timestamptz,
    PRIMARY KEY (trip_id, student_id)
);

-- The simpler lists: buses, routes, notices, kitchen, sports, uniform, books, library, expenses
-- and messages. `backend/src/school/records.rs` says which fields each kind has.
CREATE TABLE records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind text NOT NULL,
    data jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX records_kind ON records (kind, created_at);
-- One menu for each weekday.
CREATE UNIQUE INDEX records_menu_day ON records ((data->>'day')) WHERE kind = 'weeklyMenu';
