-- Earlier links for an invitation. Copying a guest's link creates a new one, because only hashes are
-- stored; this table keeps the links that were already sent working.
CREATE TABLE IF NOT EXISTS invitation_links (
    token_hash    text PRIMARY KEY,
    invitation_id text NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
    created_at    timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS invitation_links_invitation_idx ON invitation_links (invitation_id);
