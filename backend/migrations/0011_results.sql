-- The school year of a paper, so this year's Term 3 is not mixed with last year's.
ALTER TABLE exams ADD COLUMN year integer;
UPDATE exams SET year = extract(year FROM date);
ALTER TABLE exams ALTER COLUMN year SET NOT NULL;

-- A CAT or exam whose results a class's parents may see.
CREATE TABLE result_publications (
    year integer NOT NULL,
    term text NOT NULL,
    name text NOT NULL,
    grade integer NOT NULL,
    stream text NOT NULL,
    published_by text NOT NULL,
    published_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (year, term, name, grade, stream)
);

-- The class teacher's remark on a pupil's report card for one term.
CREATE TABLE report_remarks (
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    year integer NOT NULL,
    term text NOT NULL,
    body text NOT NULL,
    written_by text NOT NULL,
    written_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (student_id, year, term)
);
