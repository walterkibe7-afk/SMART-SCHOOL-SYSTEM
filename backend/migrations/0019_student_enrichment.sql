-- Enriched student records: health, discipline, leadership, clubs, competitions,
-- expanded government/KEMIS identity, and boarding/dormitory management.

-- 1. Structured Student Health & Medical Records
CREATE TABLE student_health_records (
    student_id uuid PRIMARY KEY REFERENCES students ON DELETE CASCADE,
    blood_group text NOT NULL DEFAULT ''
        CHECK (blood_group IN ('', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
    allergies text NOT NULL DEFAULT '',
    chronic_conditions text NOT NULL DEFAULT '',
    medical_notes text NOT NULL DEFAULT '',
    last_checkup_date date,
    nhif_number text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Structured Discipline Incident Log
CREATE TABLE student_discipline_records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    incident_type text NOT NULL CHECK (incident_type IN (
        'Behavioral',
        'Academic',
        'Attendance',
        'Uniform',
        'Bullying',
        'Property Damage',
        'Other'
    )),
    description text NOT NULL,
    reported_by text NOT NULL,
    action_taken text NOT NULL DEFAULT '',
    suspension_days integer NOT NULL DEFAULT 0 CHECK (suspension_days >= 0),
    incident_date date NOT NULL,
    parent_visible boolean NOT NULL DEFAULT false,
    resolved boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX student_discipline_records_student_idx
    ON student_discipline_records (student_id, incident_date DESC, created_at DESC);

-- 3. Student Leadership (Prefects / Captains)
CREATE TABLE student_leadership_roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    role_title text NOT NULL,
    scope text NOT NULL DEFAULT 'School',
    date_assigned date NOT NULL,
    date_ended date,
    notes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (date_ended IS NULL OR date_ended >= date_assigned)
);

CREATE INDEX student_leadership_roles_student_idx
    ON student_leadership_roles (student_id, date_assigned DESC);

-- 4. Clubs & Societies
CREATE TABLE clubs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    category text NOT NULL CHECK (category IN (
        'Academic',
        'Religious',
        'Community',
        'Arts & Culture',
        'Sports & Games',
        'STEM & Innovation',
        'Environment'
    )),
    patron_teacher_id uuid REFERENCES teachers ON DELETE SET NULL,
    meeting_day text NOT NULL DEFAULT '',
    description text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE student_club_memberships (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    club_id uuid NOT NULL REFERENCES clubs ON DELETE CASCADE,
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    role text NOT NULL DEFAULT 'member'
        CHECK (role IN ('member', 'secretary', 'chairperson', 'treasurer')),
    date_joined date NOT NULL DEFAULT current_date,
    date_left date,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (club_id, student_id),
    CHECK (date_left IS NULL OR date_left >= date_joined)
);

CREATE INDEX student_club_memberships_student_idx
    ON student_club_memberships (student_id);

-- 5. Competitions & Awards (Kenyan Co-Curricular Events)
CREATE TABLE student_competitions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    event_name text NOT NULL,
    category text NOT NULL DEFAULT 'Co-curricular',
    level text NOT NULL CHECK (level IN ('school', 'zonal', 'county', 'regional', 'national')),
    award text NOT NULL DEFAULT 'Participant',
    event_date date NOT NULL,
    notes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX student_competitions_student_idx
    ON student_competitions (student_id, event_date DESC);

-- 6. Expanded Government & Identity Records (KEMIS / Birth Certificate)
CREATE TABLE student_government_records (
    student_id uuid PRIMARY KEY REFERENCES students ON DELETE CASCADE,
    birth_certificate_number text NOT NULL DEFAULT '',
    verification_status text NOT NULL DEFAULT 'pending'
        CHECK (verification_status IN ('pending', 'verified', 'rejected')),
    last_synced_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Boarding / Dormitory Management
CREATE TABLE dormitories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    gender text NOT NULL DEFAULT 'Mixed' CHECK (gender IN ('M', 'F', 'Mixed')),
    capacity integer NOT NULL CHECK (capacity > 0),
    house_master text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE student_boarding_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL UNIQUE REFERENCES students ON DELETE CASCADE,
    dormitory_id uuid NOT NULL REFERENCES dormitories ON DELETE CASCADE,
    bed_number text NOT NULL,
    status text NOT NULL DEFAULT 'Active'
        CHECK (status IN ('Active', 'Checked out', 'Suspended')),
    assigned_at date NOT NULL DEFAULT current_date,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (dormitory_id, bed_number)
);
