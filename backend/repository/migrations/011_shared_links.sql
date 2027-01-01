-- One link that many people can open and fill in themselves: one for a wedding's guests, and one for
-- each committee role. The token is kept readable, unlike personal links, because the couple must be
-- able to copy it or print its QR code again at any time. It opens the invitation and its form only.
CREATE TABLE IF NOT EXISTS shared_links (
    id              text PRIMARY KEY,
    wedding_id      text NOT NULL REFERENCES weddings(id) ON DELETE CASCADE,
    link_type       text NOT NULL,
    committee_title text NOT NULL DEFAULT '',
    token           text NOT NULL UNIQUE,
    max_party_size  integer NOT NULL DEFAULT 1,
    needs_approval  boolean NOT NULL DEFAULT false,
    ask_side        boolean NOT NULL DEFAULT false,
    active          boolean NOT NULL DEFAULT true,
    created_at      timestamptz NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS shared_links_one_each_idx ON shared_links (wedding_id, link_type, lower(committee_title));

-- People waiting for the couple's approval. They are kept apart from invitations, so nobody waiting
-- is counted as a guest or can open anything private. Approval turns a request into an invitation.
CREATE TABLE IF NOT EXISTS join_requests (
    id              text PRIMARY KEY,
    wedding_id      text NOT NULL REFERENCES weddings(id) ON DELETE CASCADE,
    token_hash      text NOT NULL UNIQUE,
    request_type    text NOT NULL,
    name            text NOT NULL,
    phone           text NOT NULL DEFAULT '',
    email           text NOT NULL DEFAULT '',
    committee_title text NOT NULL DEFAULT '',
    reply           text NOT NULL DEFAULT '',
    party_size      integer NOT NULL DEFAULT 0,
    max_party_size  integer NOT NULL DEFAULT 1,
    guest_side      text NOT NULL DEFAULT '',
    message         text NOT NULL DEFAULT '',
    created_at      timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS join_requests_wedding_idx ON join_requests (wedding_id, created_at, id);

-- Which side of the couple a guest said they are from: bride, groom, or blank when not asked.
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS guest_side text NOT NULL DEFAULT '';
-- The committee's WhatsApp group invite link. Only the couple, their planner and committee see it.
ALTER TABLE weddings ADD COLUMN IF NOT EXISTS whatsapp_group text NOT NULL DEFAULT '';
