-- Additive migration. No real data is copied. Pilot scope requires a separate
-- server-only enable flag and an approved AES-256 key, with a recovery plan.
CREATE TABLE IF NOT EXISTS loop_center.document_returns (
 id uuid PRIMARY KEY, firm text NOT NULL, item text NOT NULL, folder text NOT NULL,
 checklist text NOT NULL, creator text NOT NULL,
 digest text NOT NULL UNIQUE CHECK (length(digest)=64),
 pin_mac text NOT NULL CHECK(length(pin_mac)=64),
 expires timestamptz NOT NULL, attempts int NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 state text NOT NULL DEFAULT 'Requested' CHECK (state IN ('Requested','Quarantined','Received','Rejected','Revoked')),
 file_name text, ciphertext bytea CHECK (octet_length(ciphertext) BETWEEN 29 AND 2097180),
 created timestamptz NOT NULL DEFAULT now(), uploaded timestamptz, reviewed timestamptz,
 FOREIGN KEY (firm,item) REFERENCES loop_center.records(firm,id),
 FOREIGN KEY (firm,creator) REFERENCES loop_center.members(firm,id)
);
CREATE INDEX IF NOT EXISTS document_returns_contact ON loop_center.document_returns(firm,item,created DESC);
CREATE UNIQUE INDEX IF NOT EXISTS document_returns_pending ON loop_center.document_returns(firm,item,checklist) WHERE state IN ('Requested','Quarantined');
REVOKE ALL ON loop_center.document_returns FROM PUBLIC;
