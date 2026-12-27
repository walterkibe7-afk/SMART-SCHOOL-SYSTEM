CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username text NOT NULL UNIQUE CHECK (username = lower(username)),
    display_name text NOT NULL,
    role text NOT NULL CHECK (role IN (
        'Admin', 'Registrar', 'Teacher', 'Bursar', 'Exams officer', 'Transport officer',
        'Kitchen manager', 'Sports master', 'Store keeper', 'Librarian', 'Parent'
    )),
    password_hash text NOT NULL,
    must_change_password boolean NOT NULL DEFAULT true,
    -- Raised to end every session of the account at once.
    session_version integer NOT NULL DEFAULT 0,
    disabled_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
