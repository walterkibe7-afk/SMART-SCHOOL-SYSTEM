-- Written only by the server. Never update or delete rows.
-- "IF NOT EXISTS" because databases set up before the Rust server already have this table.
CREATE TABLE IF NOT EXISTS audit_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at timestamptz NOT NULL DEFAULT now(),
    actor text NOT NULL,
    role text NOT NULL,
    domain text NOT NULL,
    action text NOT NULL,
    detail text NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_log_created_at_idx ON audit_log (created_at);
