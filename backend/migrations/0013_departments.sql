-- Subjects grouped into departments. A teacher is in the department of every subject they teach.
CREATE TABLE departments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL
);
CREATE UNIQUE INDEX departments_name ON departments (lower(name));

-- A subject is in one department at most.
CREATE TABLE department_subjects (
    subject text NOT NULL,
    department_id uuid NOT NULL REFERENCES departments ON DELETE CASCADE
);
CREATE UNIQUE INDEX department_subjects_once ON department_subjects (lower(subject));
