-- Additive internal pilot schema. Enable scheduled delivery only after
-- recipient verification, scope approval and synthetic preview tests.
CREATE TABLE IF NOT EXISTS loop_center.source_report_configs (
 firm text NOT NULL REFERENCES loop_center.firms(id), source text NOT NULL,
 cols jsonb NOT NULL, start_day date NOT NULL, send_time text NOT NULL,
 timezone text NOT NULL, recipient text NOT NULL DEFAULT '',
 enabled boolean NOT NULL DEFAULT false, revision int NOT NULL DEFAULT 1,
 created_day date NOT NULL, updated timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(firm,source)
);
CREATE TABLE IF NOT EXISTS loop_center.source_report_milestones (
 id bigserial PRIMARY KEY, firm text NOT NULL REFERENCES loop_center.firms(id),
 intake bigint NOT NULL REFERENCES loop_center.events(id),
 field text NOT NULL, value text NOT NULL, actor text NOT NULL,
 logged timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS source_report_milestones_lookup ON loop_center.source_report_milestones(firm,intake,id);
CREATE TABLE IF NOT EXISTS loop_center.source_report_runs (
 id uuid PRIMARY KEY, firm text NOT NULL, source text NOT NULL, local_day date NOT NULL,
 config_revision int NOT NULL, report_csv text NOT NULL, row_count int NOT NULL,
 recipient text NOT NULL, mail_subject text NOT NULL, mail_body text NOT NULL,
 state text NOT NULL DEFAULT 'Pending' CHECK(state IN ('Pending','Sending','Sent','Review')),
 attempts int NOT NULL DEFAULT 0, provider_id text, created timestamptz NOT NULL DEFAULT now(), attempted timestamptz,
 UNIQUE(firm,source,local_day), FOREIGN KEY(firm,source) REFERENCES loop_center.source_report_configs(firm,source)
);
CREATE INDEX IF NOT EXISTS source_report_runs_lookup ON loop_center.source_report_runs(firm,source,local_day DESC);
REVOKE ALL ON loop_center.source_report_configs,loop_center.source_report_milestones,loop_center.source_report_runs FROM PUBLIC;
