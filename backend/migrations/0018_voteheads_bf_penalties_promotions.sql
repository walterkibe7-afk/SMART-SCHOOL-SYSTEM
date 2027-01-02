-- Split fees into voteheads, track priority allocations, reasoned penalties, and historical ledgers.

ALTER TABLE term_fees
    ADD COLUMN exam numeric(12, 2) NOT NULL DEFAULT 0 CHECK (exam >= 0),
    ADD COLUMN development numeric(12, 2) NOT NULL DEFAULT 0 CHECK (development >= 0);

-- Allow Graduated/Alumni status for year-end promotion rollover.
ALTER TABLE students DROP CONSTRAINT IF EXISTS students_status_check;
ALTER TABLE students
    ADD CONSTRAINT students_status_check
    CHECK (status IN ('Active', 'Transferred out', 'Withdrawn', 'Graduated'));

-- Priority order for allocating payments across voteheads (1 = highest priority).
CREATE TABLE votehead_priorities (
    votehead text PRIMARY KEY CHECK (votehead IN (
        'Brought Forward',
        'Penalty',
        'Lunch/Kitchen',
        'Transport',
        'Tuition',
        'Exam',
        'Activity',
        'Books',
        'Development'
    )),
    priority integer NOT NULL UNIQUE CHECK (priority > 0)
);

INSERT INTO votehead_priorities (votehead, priority) VALUES
    ('Brought Forward', 1),
    ('Penalty', 2),
    ('Lunch/Kitchen', 3),
    ('Transport', 4),
    ('Tuition', 5),
    ('Exam', 6),
    ('Activity', 7),
    ('Books', 8),
    ('Development', 9);

-- Exact votehead allocation for each payment.
CREATE TABLE payment_allocations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id uuid NOT NULL REFERENCES payments ON DELETE CASCADE,
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    votehead text NOT NULL CHECK (votehead IN (
        'Brought Forward',
        'Penalty',
        'Lunch/Kitchen',
        'Transport',
        'Tuition',
        'Exam',
        'Activity',
        'Books',
        'Development',
        'Credit'
    )),
    amount numeric(12, 2) NOT NULL CHECK (amount > 0),
    year integer NOT NULL,
    term text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX payment_allocations_student_idx ON payment_allocations (student_id, year, term);
CREATE INDEX payment_allocations_payment_idx ON payment_allocations (payment_id);

-- Reasoned ad-hoc debits/penalties applied by Bursar or Admin.
CREATE TABLE fee_penalties (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    year integer NOT NULL,
    term text NOT NULL,
    amount numeric(12, 2) NOT NULL CHECK (amount > 0),
    category text NOT NULL DEFAULT 'Other' CHECK (category IN (
        'Lost Library Book',
        'Broken Lab Equipment',
        'Late Fee',
        'Damage',
        'Other'
    )),
    reason text NOT NULL,
    recorded_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX fee_penalties_student_idx ON fee_penalties (student_id, year, term);

-- Historical term fee ledger snapshots preserved across term rollovers and class promotions.
CREATE TABLE fee_ledger_snapshots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    year integer NOT NULL,
    term text NOT NULL,
    grade integer NOT NULL,
    stream text NOT NULL,
    brought_forward numeric(12, 2) NOT NULL,
    tuition numeric(12, 2) NOT NULL DEFAULT 0,
    meals numeric(12, 2) NOT NULL DEFAULT 0,
    activity numeric(12, 2) NOT NULL DEFAULT 0,
    books numeric(12, 2) NOT NULL DEFAULT 0,
    exam numeric(12, 2) NOT NULL DEFAULT 0,
    development numeric(12, 2) NOT NULL DEFAULT 0,
    transport numeric(12, 2) NOT NULL DEFAULT 0,
    penalties numeric(12, 2) NOT NULL DEFAULT 0,
    paid numeric(12, 2) NOT NULL DEFAULT 0,
    closing_balance numeric(12, 2) NOT NULL,
    closed_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (student_id, year, term)
);

CREATE INDEX fee_ledger_snapshots_student_idx ON fee_ledger_snapshots (student_id, year DESC, term DESC);
