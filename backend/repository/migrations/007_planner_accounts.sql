-- Accounts are either for a couple planning their own wedding or for a professional planner who
-- creates and manages several client weddings. Existing accounts stay couple accounts.
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_type text NOT NULL DEFAULT 'couple';
ALTER TABLE users ADD COLUMN IF NOT EXISTS company_name text NOT NULL DEFAULT '';
ALTER TABLE users ADD CONSTRAINT users_account_type_check CHECK (account_type IN ('couple', 'planner'));
