-- Every subject that is taught gets a department by itself, so nobody has to set them up.
-- A subject an Admin has already placed stays where it is.
CREATE FUNCTION place_subject(taught text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    wanted text := CASE
        WHEN lower(taught) ~ 'english|kiswahili|language|literacy|french|arabic|german' THEN 'Languages'
        WHEN lower(taught) ~ 'math|science|environment|agriculture|biology|chemistry|physics|computer'
            THEN 'Mathematics and Sciences'
        ELSE 'Humanities and Arts'
    END;
BEGIN
    IF EXISTS (SELECT 1 FROM department_subjects WHERE lower(subject) = lower(taught)) THEN
        RETURN;
    END IF;
    INSERT INTO departments (name) VALUES (wanted) ON CONFLICT DO NOTHING;
    INSERT INTO department_subjects (subject, department_id)
        SELECT taught, id FROM departments WHERE lower(name) = lower(wanted)
        ON CONFLICT DO NOTHING;
END $$;

CREATE FUNCTION place_new_subject() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM place_subject(NEW.subject);
    RETURN NEW;
END $$;

CREATE TRIGGER class_subjects_department AFTER INSERT ON class_subjects
    FOR EACH ROW EXECUTE FUNCTION place_new_subject();

SELECT place_subject(subject) FROM (SELECT DISTINCT subject FROM class_subjects ORDER BY subject) s;
