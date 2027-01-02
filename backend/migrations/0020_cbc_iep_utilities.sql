-- True CBC competency hierarchy, learner portfolios, schemes of work, lesson plans,
-- special needs & IEP compliance, and exam rooms / seating plans.

-- 1. CBC Competency Hierarchy: learning_areas -> strands -> sub_strands -> competencies
CREATE TABLE cbc_strands (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    learning_area text NOT NULL,
    grade integer NOT NULL CHECK (grade BETWEEN 1 AND 6),
    code text NOT NULL DEFAULT '',
    name text NOT NULL,
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (learning_area, grade, name)
);

CREATE TABLE cbc_sub_strands (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    strand_id uuid NOT NULL REFERENCES cbc_strands ON DELETE CASCADE,
    code text NOT NULL DEFAULT '',
    name text NOT NULL,
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (strand_id, name)
);

CREATE TABLE cbc_competencies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sub_strand_id uuid NOT NULL REFERENCES cbc_sub_strands ON DELETE CASCADE,
    code text NOT NULL DEFAULT '',
    description text NOT NULL,
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (sub_strand_id, description)
);

CREATE TABLE cbc_assessments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    competency_id uuid NOT NULL REFERENCES cbc_competencies ON DELETE CASCADE,
    term text NOT NULL,
    year integer NOT NULL,
    level text NOT NULL CHECK (level IN ('BE', 'AE', 'ME', 'EE')),
    evidence_note text NOT NULL DEFAULT '',
    assessed_by uuid REFERENCES teachers ON DELETE SET NULL,
    assessed_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (student_id, competency_id, term, year)
);

CREATE INDEX cbc_assessments_student_idx ON cbc_assessments (student_id, year, term);

-- 2. Learner Portfolios (evidence & observations per strand)
CREATE TABLE learner_portfolios (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    learning_area text NOT NULL,
    strand_id uuid REFERENCES cbc_strands ON DELETE SET NULL,
    title text NOT NULL,
    observation text NOT NULL DEFAULT '',
    evidence_type text NOT NULL DEFAULT 'Observation'
        CHECK (evidence_type IN ('Photo', 'Document', 'Observation', 'Project', 'Audio')),
    evidence_url text NOT NULL DEFAULT '',
    term text NOT NULL,
    year integer NOT NULL,
    recorded_by uuid REFERENCES teachers ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX learner_portfolios_student_idx ON learner_portfolios (student_id, created_at DESC);

-- 3. Schemes of Work & Lesson Planner (Academics)
CREATE TABLE schemes_of_work (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    grade integer NOT NULL CHECK (grade BETWEEN 1 AND 6),
    learning_area text NOT NULL,
    term text NOT NULL,
    year integer NOT NULL,
    week integer NOT NULL CHECK (week BETWEEN 1 AND 20),
    strand text NOT NULL,
    sub_strand text NOT NULL DEFAULT '',
    lesson_topic text NOT NULL,
    learning_outcomes text NOT NULL DEFAULT '',
    resources text NOT NULL DEFAULT '',
    assessment_method text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'Planned' CHECK (status IN ('Planned', 'In Progress', 'Completed')),
    teacher_id uuid REFERENCES teachers ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX schemes_of_work_idx ON schemes_of_work (year, term, grade, learning_area, week);

CREATE TABLE lesson_plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    scheme_id uuid REFERENCES schemes_of_work ON DELETE SET NULL,
    grade integer NOT NULL CHECK (grade BETWEEN 1 AND 6),
    stream text NOT NULL,
    learning_area text NOT NULL,
    lesson_date date NOT NULL,
    lesson_time text NOT NULL DEFAULT '',
    objectives text NOT NULL,
    activities text NOT NULL DEFAULT '',
    reflection text NOT NULL DEFAULT '',
    teacher_id uuid REFERENCES teachers ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX lesson_plans_idx ON lesson_plans (lesson_date DESC, grade, stream);

-- 4. Special Needs & IEP Compliance
CREATE TABLE student_special_needs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL UNIQUE REFERENCES students ON DELETE CASCADE,
    category text NOT NULL,
    accommodations jsonb NOT NULL DEFAULT '[]'::jsonb,
    extra_time_minutes integer NOT NULL DEFAULT 0 CHECK (extra_time_minutes >= 0),
    iep_goals text NOT NULL DEFAULT '',
    support_strategies text NOT NULL DEFAULT '',
    review_date date,
    status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Monitoring', 'Exited')),
    updated_by text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Exam Rooms & Exam Seating Planner (no mixed streams)
CREATE TABLE exam_rooms (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    capacity integer NOT NULL CHECK (capacity > 0),
    rows_count integer NOT NULL DEFAULT 5 CHECK (rows_count > 0),
    cols_count integer NOT NULL DEFAULT 6 CHECK (cols_count > 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE exam_seating_plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_name text NOT NULL,
    room_id uuid NOT NULL REFERENCES exam_rooms ON DELETE CASCADE,
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    seat_number integer NOT NULL CHECK (seat_number > 0),
    seat_label text NOT NULL,
    grade integer NOT NULL,
    stream text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (exam_name, student_id),
    UNIQUE (exam_name, room_id, seat_number)
);

CREATE INDEX exam_seating_plans_exam_idx ON exam_seating_plans (exam_name, room_id, seat_number);

-- Seed starter KICD CBC strands/sub-strands/competencies for immediate usability
WITH s1 AS (
    INSERT INTO cbc_strands (learning_area, grade, code, name, sort_order)
    VALUES
        ('Mathematics', 4, 'MAT.4.1', 'Numbers', 1),
        ('English', 4, 'ENG.4.1', 'Listening and Speaking', 1),
        ('Science and Technology', 4, 'SCI.4.1', 'Living Things', 1),
        ('Mathematics', 1, 'MAT.1.1', 'Numbers', 1)
    ON CONFLICT DO NOTHING
    RETURNING id, code
),
ss1 AS (
    INSERT INTO cbc_sub_strands (strand_id, code, name, sort_order)
    SELECT id, code || '.1', CASE code
        WHEN 'MAT.4.1' THEN 'Whole Numbers & Place Value'
        WHEN 'ENG.4.1' THEN 'Pronunciation and Vocabulary'
        WHEN 'SCI.4.1' THEN 'Plants and Animals'
        ELSE 'Pre-Number Activities'
    END, 1
    FROM s1
    ON CONFLICT DO NOTHING
    RETURNING id, code
)
INSERT INTO cbc_competencies (sub_strand_id, code, description, sort_order)
SELECT id, code || '.1', CASE code
    WHEN 'MAT.4.1.1' THEN 'Identify place value and total value of digits up to tens of thousands'
    WHEN 'ENG.4.1.1' THEN 'Articulate target sounds accurately and use polite expressions in context'
    WHEN 'SCI.4.1.1' THEN 'Classify plants into flowering and non-flowering with observable features'
    ELSE 'Sort, match, and group objects by size, colour, and shape'
END, 1
FROM ss1
ON CONFLICT DO NOTHING;

-- Seed default exam rooms
INSERT INTO exam_rooms (name, capacity, rows_count, cols_count)
VALUES
    ('Hall A', 30, 5, 6),
    ('Hall B', 30, 5, 6),
    ('Room 101', 24, 4, 6),
    ('Room 102', 24, 4, 6)
ON CONFLICT DO NOTHING;
