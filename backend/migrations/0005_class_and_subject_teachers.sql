-- One teacher is in charge of each class, and a teacher is in charge of one class at most.
-- Empty until an Admin chooses someone.
ALTER TABLE streams ADD COLUMN class_teacher_id uuid UNIQUE REFERENCES teachers ON DELETE SET NULL;

-- Who teaches each subject in each class.
CREATE TABLE class_subjects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    grade integer NOT NULL,
    stream text NOT NULL,
    subject text NOT NULL,
    teacher_id uuid NOT NULL REFERENCES teachers ON DELETE CASCADE,
    FOREIGN KEY (grade, stream) REFERENCES streams (grade, stream)
);
CREATE UNIQUE INDEX class_subjects_once ON class_subjects (grade, stream, lower(subject));

-- The old list said which classes a teacher was "assigned to" without saying why. Where a class
-- had one such teacher, and that teacher no other class, they were its class teacher.
UPDATE streams s SET class_teacher_id = c.teacher_id
FROM teacher_classes c
WHERE c.grade = s.grade AND c.stream = s.stream
  AND (SELECT count(*) FROM teacher_classes x WHERE x.grade = c.grade AND x.stream = c.stream) = 1
  AND (SELECT count(*) FROM teacher_classes x WHERE x.teacher_id = c.teacher_id) = 1;

-- Subject teachers come from the timetable: whoever has most of the subject's lessons in the class.
INSERT INTO class_subjects (grade, stream, subject, teacher_id)
SELECT DISTINCT ON (grade, stream, lower(subject)) grade, stream, subject, teacher_id
FROM (SELECT grade, stream, subject, teacher_id, count(*) AS lessons
      FROM timetable GROUP BY grade, stream, subject, teacher_id) t
ORDER BY grade, stream, lower(subject), lessons DESC, teacher_id;

DROP TABLE teacher_classes;
