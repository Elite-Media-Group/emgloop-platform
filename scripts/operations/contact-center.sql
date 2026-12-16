CREATE SCHEMA IF NOT EXISTS loop_center;
REVOKE ALL ON SCHEMA loop_center FROM PUBLIC;
CREATE TABLE IF NOT EXISTS loop_center.firms (
 id text PRIMARY KEY, org text NOT NULL, crm text, name text NOT NULL, vertical text NOT NULL,
 plan text NOT NULL CHECK(plan IN ('Core','Professional','Enterprise')),
 seats int NOT NULL CHECK(seats BETWEEN 1 AND 500), status text NOT NULL DEFAULT 'Active',
 created timestamptz NOT NULL DEFAULT now(), trial_end timestamptz, settings jsonb NOT NULL DEFAULT '{}',
 revision int NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS loop_center.members (
 id text PRIMARY KEY, firm text NOT NULL REFERENCES loop_center.firms(id),
 name text NOT NULL, email text NOT NULL, role text NOT NULL CHECK(role IN ('Manager','Agent','Observer')),
 active boolean NOT NULL DEFAULT true, secret text, invite text UNIQUE, expires timestamptz,
 presence text NOT NULL DEFAULT 'Offline', failures int NOT NULL DEFAULT 0, locked_until timestamptz,
 UNIQUE (firm,email), UNIQUE(firm,id)
);
CREATE TABLE IF NOT EXISTS loop_center.sessions (
 digest text PRIMARY KEY, member text NOT NULL REFERENCES loop_center.members(id), expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS loop_center.records (
 id text PRIMARY KEY, firm text NOT NULL REFERENCES loop_center.firms(id), owner text, crm text, phone text,
 data jsonb NOT NULL, revision int NOT NULL DEFAULT 1,
 updated timestamptz NOT NULL DEFAULT now(), created timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (firm,owner) REFERENCES loop_center.members(firm,id), UNIQUE(firm,crm), UNIQUE(firm,id)
);
CREATE INDEX IF NOT EXISTS cc_firm_time ON loop_center.records(firm,updated DESC);
CREATE UNIQUE INDEX IF NOT EXISTS cc_active_agent ON loop_center.records(firm,(data->'active'->>'by')) WHERE data->'active'->>'by' IS NOT NULL;
CREATE TABLE IF NOT EXISTS loop_center.events (
 id bigserial PRIMARY KEY, firm text NOT NULL REFERENCES loop_center.firms(id), actor text NOT NULL,
 item text, kind text NOT NULL, detail jsonb NOT NULL DEFAULT '{}', logged timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(firm,item) REFERENCES loop_center.records(firm,id)
);
CREATE INDEX IF NOT EXISTS cc_log ON loop_center.events(firm,logged DESC);
CREATE TABLE IF NOT EXISTS loop_center.usage (
 firm text NOT NULL REFERENCES loop_center.firms(id), period text NOT NULL, revision int NOT NULL,
 data jsonb NOT NULL, editor text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(firm,period,revision)
);
REVOKE ALL ON ALL TABLES IN SCHEMA loop_center FROM PUBLIC;
CREATE TABLE IF NOT EXISTS loop_center.billing (
 firm text PRIMARY KEY REFERENCES loop_center.firms(id), profile jsonb NOT NULL DEFAULT '{}',
 revision integer NOT NULL DEFAULT 0, customer text UNIQUE, subscription text UNIQUE,
 auto_enabled boolean NOT NULL DEFAULT false, threshold integer NOT NULL DEFAULT 2000,
 amount integer NOT NULL DEFAULT 20000, requested text, updated timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS loop_center.ledger (
 ref text PRIMARY KEY, firm text NOT NULL REFERENCES loop_center.firms(id), kind text NOT NULL,
 amount bigint NOT NULL, delta bigint NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cc_balance ON loop_center.ledger(firm,created DESC);
REVOKE ALL ON ALL TABLES IN SCHEMA loop_center FROM PUBLIC;
