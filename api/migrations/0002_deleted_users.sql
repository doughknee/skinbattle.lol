-- Retain only the subject so a still-valid token cannot recreate an account.
CREATE TABLE IF NOT EXISTS deleted_users (
    logto_sub  TEXT PRIMARY KEY,
    deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
