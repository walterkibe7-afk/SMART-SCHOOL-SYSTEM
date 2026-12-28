-- The school's programme for the year: term dates, holidays, exam weeks and events.
CREATE TABLE calendar_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind text NOT NULL CHECK (kind IN ('Term', 'Holiday', 'Exam week', 'Event')),
    title text NOT NULL,
    starts date NOT NULL,
    ends date NOT NULL CHECK (ends >= starts),
    added_by text NOT NULL
);
