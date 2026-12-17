CREATE TABLE IF NOT EXISTS loop_center.contact_files (
 id uuid PRIMARY KEY, firm text NOT NULL, item text, folder text NOT NULL, actor text NOT NULL,
 name text NOT NULL, body bytea NOT NULL CHECK(octet_length(body) BETWEEN 1 AND 2097152),
 created timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (firm,item) REFERENCES loop_center.records(firm,id)
);
CREATE INDEX IF NOT EXISTS contact_files_lookup ON loop_center.contact_files(firm,item,created);
