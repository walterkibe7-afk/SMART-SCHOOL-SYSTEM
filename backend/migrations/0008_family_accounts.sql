-- Both parents share one account: one password, and either one's phone number signs in.
ALTER TABLE users
    ADD COLUMN second_phone text UNIQUE,
    ADD COLUMN second_name text,
    ADD CONSTRAINT second_parent CHECK (
        (second_phone IS NULL AND second_name IS NULL)
        OR (role = 'Parent' AND second_phone <> username AND second_name IS NOT NULL));
ALTER TABLE parent_signups
    ADD COLUMN second_relationship text CHECK (second_relationship IN ('Mother', 'Father', 'Guardian'));

-- A phone number or email signs in to one account only, whichever parent it belongs to.
CREATE FUNCTION one_account_per_login() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('users.login'));
    IF EXISTS (SELECT 1 FROM users u WHERE u.id <> NEW.id
               AND (u.username IN (NEW.username, NEW.second_phone) OR u.second_phone IN (NEW.username, NEW.second_phone))) THEN
        RAISE unique_violation USING MESSAGE = 'login already in use';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER one_account_per_login BEFORE INSERT OR UPDATE OF username, second_phone ON users
    FOR EACH ROW EXECUTE FUNCTION one_account_per_login();

-- The children each working parent account opens.
CREATE VIEW family_children AS
SELECT DISTINCT u.id AS user_id, l.student_id
FROM users u
JOIN guardians g ON g.phone IN (u.username, u.second_phone) OR g.email = u.username
JOIN student_guardians l ON l.guardian_id = g.id
WHERE u.role = 'Parent' AND NOT u.awaiting_approval AND u.disabled_at IS NULL;
