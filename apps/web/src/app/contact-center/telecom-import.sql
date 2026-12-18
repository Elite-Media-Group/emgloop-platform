-- A read-only provider sync writes aggregate observations, not invoices or
-- verified charges. Separate from loop_center.usage's finance approval ledger.
CREATE TABLE IF NOT EXISTS loop_center.telecom_daily (
 firm text NOT NULL REFERENCES loop_center.firms(id), day date NOT NULL,
 data jsonb NOT NULL, fetched_at timestamptz NOT NULL,
 PRIMARY KEY(firm,day)
);
REVOKE ALL ON loop_center.telecom_daily FROM PUBLIC;
