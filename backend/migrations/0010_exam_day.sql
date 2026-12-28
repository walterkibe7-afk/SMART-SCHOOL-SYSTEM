-- Exam day: who supervises each paper, who was absent, and when its marks were submitted.

-- A paper now belongs to one class, so it has one supervisor and is submitted once.
-- Papers that covered a whole grade are split into one for each stream, marks included.
CREATE TEMPORARY TABLE split ON COMMIT DROP AS
    SELECT e.id AS old_id, c.stream, gen_random_uuid() AS new_id
    FROM exams e JOIN streams c ON c.grade = e.grade WHERE e.stream = '';
INSERT INTO exams (id, name, kind, subject, grade, stream, date, time, venue, term)
    SELECT s.new_id, e.name, e.kind, e.subject, e.grade, s.stream, e.date, e.time, e.venue, e.term
    FROM split s JOIN exams e ON e.id = s.old_id;
INSERT INTO exam_marks (exam_id, student_id, score, entered_by, entered_at)
    SELECT s.new_id, m.student_id, m.score, m.entered_by, m.entered_at
    FROM split s JOIN exam_marks m ON m.exam_id = s.old_id
    JOIN students p ON p.id = m.student_id AND p.stream = s.stream;
DELETE FROM exams WHERE id IN (SELECT old_id FROM split);

ALTER TABLE exams
    ADD COLUMN supervisor_id uuid REFERENCES teachers ON DELETE SET NULL,
    ADD COLUMN submitted_at timestamptz,
    ADD COLUMN submitted_by text NOT NULL DEFAULT '';

-- A pupil who did not sit a paper. They have no mark, and none is missing.
CREATE TABLE exam_absences (
    exam_id uuid NOT NULL REFERENCES exams ON DELETE CASCADE,
    student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
    recorded_by text NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (exam_id, student_id)
);
