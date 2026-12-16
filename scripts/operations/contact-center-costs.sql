CREATE SCHEMA IF NOT EXISTS loop_costs;
CREATE TABLE IF NOT EXISTS loop_costs.seat_revision (
 org text NOT NULL, period text NOT NULL, company text NOT NULL, agent text NOT NULL,
 revision integer NOT NULL CHECK (revision>0), data jsonb NOT NULL, editor text NOT NULL,
 saved timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(org,period,company,agent,revision)
);
REVOKE ALL ON SCHEMA loop_costs FROM PUBLIC;
REVOKE ALL ON loop_costs.seat_revision FROM PUBLIC;