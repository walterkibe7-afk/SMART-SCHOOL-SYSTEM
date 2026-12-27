CREATE TABLE streams (
    id text PRIMARY KEY,
    grade integer NOT NULL,
    stream text NOT NULL,
    capacity integer NOT NULL CHECK (capacity > 0),
    room text NOT NULL,
    UNIQUE (grade, stream)
);

INSERT INTO streams (id, grade, stream, capacity, room)
SELECT 'g' || grade || '-' || lower(stream), grade, stream, capacity, room
FROM (VALUES
    (1, 'Blue', 15, 'Block A · 101'), (1, 'Yellow', 15, 'Block A · 102'),
    (2, 'Blue', 10, 'Block A · 201'), (2, 'Yellow', 10, 'Block A · 202'),
    (3, 'Blue', 15, 'Block B · 101'), (3, 'Yellow', 15, 'Block B · 102'),
    (4, 'Blue', 15, 'Block B · 201'), (4, 'Yellow', 15, 'Block B · 202'),
    (5, 'Blue', 15, 'Block C · 101'), (5, 'Yellow', 15, 'Block C · 102'),
    (6, 'Blue', 12, 'Block C · 201'), (6, 'Yellow', 12, 'Block C · 202')
) AS s (grade, stream, capacity, room);

-- Phone and email are stored in the same form as account usernames, which is how they are matched.
CREATE TABLE guardians (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    relationship text NOT NULL CHECK (relationship IN ('Mother', 'Father', 'Guardian')),
    phone text NOT NULL,
    email text NOT NULL DEFAULT '',
    location text NOT NULL DEFAULT ''
);

CREATE SEQUENCE admission_numbers;

CREATE TABLE students (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admission_number text NOT NULL UNIQUE,
    name text NOT NULL,
    gender text NOT NULL CHECK (gender IN ('M', 'F')),
    grade integer NOT NULL,
    stream text NOT NULL,
    year integer NOT NULL,
    term text NOT NULL,
    status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Transferred out', 'Withdrawn')),
    date_admitted date NOT NULL,
    -- Buses are not in the database yet, so this is not a foreign key.
    transport_route_id text,
    boarding_status text NOT NULL DEFAULT 'Lunch Program',
    health_note text NOT NULL DEFAULT 'Pending intake review',
    discipline_note text NOT NULL DEFAULT 'Good standing',
    term_fee numeric(12, 2) NOT NULL,
    fee_paid numeric(12, 2) NOT NULL DEFAULT 0,
    kemis_upi text NOT NULL DEFAULT '',
    kemis_status text NOT NULL DEFAULT 'Not registered'
        CHECK (kemis_status IN ('Not registered', 'Registered', 'Needs fixing')),
    kemis_date date,
    kemis_note text NOT NULL DEFAULT 'Newly admitted — pending UPI registration.',
    FOREIGN KEY (grade, stream) REFERENCES streams (grade, stream)
);

CREATE TABLE student_guardians (
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    guardian_id uuid NOT NULL REFERENCES guardians ON DELETE CASCADE,
    PRIMARY KEY (student_id, guardian_id)
);

CREATE TABLE teachers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_number text NOT NULL UNIQUE,
    name text NOT NULL,
    role_title text NOT NULL,
    phone text NOT NULL DEFAULT '',
    email text NOT NULL DEFAULT '',
    tsc_number text NOT NULL DEFAULT '',
    subjects text[] NOT NULL DEFAULT '{}',
    attendance text NOT NULL DEFAULT 'Present' CHECK (attendance IN ('Present', 'Absent', 'On Leave', 'Late'))
);

CREATE TABLE teacher_classes (
    teacher_id uuid NOT NULL REFERENCES teachers ON DELETE CASCADE,
    grade integer NOT NULL,
    stream text NOT NULL,
    PRIMARY KEY (teacher_id, grade, stream),
    FOREIGN KEY (grade, stream) REFERENCES streams (grade, stream)
);

CREATE TABLE timetable (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    day text NOT NULL CHECK (day IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday')),
    period text NOT NULL,
    subject text NOT NULL,
    teacher_id uuid NOT NULL REFERENCES teachers ON DELETE CASCADE,
    grade integer NOT NULL,
    stream text NOT NULL,
    room text NOT NULL DEFAULT '',
    UNIQUE (teacher_id, day, period),
    UNIQUE (grade, stream, day, period),
    FOREIGN KEY (grade, stream) REFERENCES streams (grade, stream)
);

CREATE TABLE leave_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id uuid NOT NULL REFERENCES teachers ON DELETE CASCADE,
    type text NOT NULL CHECK (type IN ('Sick', 'Personal', 'Workshop', 'Compassionate')),
    start_date date NOT NULL,
    end_date date NOT NULL CHECK (end_date >= start_date),
    reason text NOT NULL,
    status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
    requested_at timestamptz NOT NULL DEFAULT now()
);

-- One register per class per lesson. The lesson's details are copied, so later
-- timetable changes do not rewrite history.
CREATE TABLE registers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    date date NOT NULL,
    period text NOT NULL,
    subject text NOT NULL,
    grade integer NOT NULL,
    stream text NOT NULL,
    teacher_id uuid REFERENCES teachers ON DELETE SET NULL,
    teacher_name text NOT NULL,
    submitted_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (date, grade, stream, period)
);

CREATE TABLE register_entries (
    register_id uuid NOT NULL REFERENCES registers ON DELETE CASCADE,
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    mark text NOT NULL CHECK (mark IN ('Present', 'Absent', 'Late')),
    PRIMARY KEY (register_id, student_id)
);

CREATE TABLE register_corrections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    register_id uuid NOT NULL REFERENCES registers ON DELETE CASCADE,
    corrected_by text NOT NULL,
    corrected_at timestamptz NOT NULL DEFAULT now(),
    reason text NOT NULL,
    changed_count integer NOT NULL
);
