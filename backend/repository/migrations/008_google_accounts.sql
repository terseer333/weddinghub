-- The stable Google account identifier ("sub") for people who sign in with Google. It is null for
-- password-only accounts, and one Google account can open only one WeddingHub account.
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id text;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_id_idx ON users (google_id) WHERE google_id IS NOT NULL;
