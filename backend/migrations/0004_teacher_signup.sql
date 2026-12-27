-- Set on an account a teacher asked for themselves, until an Admin approves it.
ALTER TABLE users ADD COLUMN awaiting_approval boolean NOT NULL DEFAULT false;
