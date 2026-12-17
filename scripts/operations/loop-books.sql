CREATE SCHEMA IF NOT EXISTS loop_books;
REVOKE ALL ON SCHEMA loop_books FROM PUBLIC;
CREATE TABLE IF NOT EXISTS loop_books.account (
 org text PRIMARY KEY, realm text UNIQUE NOT NULL, owner_id text NOT NULL,
 company text NOT NULL, baseline jsonb NOT NULL, current_book jsonb NOT NULL,
 revision integer NOT NULL DEFAULT 1, updated timestamptz NOT NULL DEFAULT now(),
 token_box text, nonce_hash text, nonce_until timestamptz
);
CREATE TABLE IF NOT EXISTS loop_books.drafts (
 id uuid PRIMARY KEY, org text REFERENCES loop_books.account(org) NOT NULL,
 data jsonb NOT NULL, status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Posting','Recorded','Archived')),
 actor text NOT NULL, created timestamptz DEFAULT now(), updated timestamptz DEFAULT now(),
 remote_id text, UNIQUE(org,remote_id)
);
CREATE TABLE IF NOT EXISTS loop_books.activity (
 id bigserial PRIMARY KEY, org text REFERENCES loop_books.account(org) NOT NULL,
 actor text NOT NULL, action text NOT NULL, logged timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON ALL TABLES IN SCHEMA loop_books FROM PUBLIC;
