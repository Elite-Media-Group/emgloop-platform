CREATE TABLE IF NOT EXISTS loop_center.messages(
 id uuid PRIMARY KEY,firm text NOT NULL,item text NOT NULL, actor text NOT NULL,
 channel text NOT NULL CHECK (channel IN ('sms','email')),
 direction text NOT NULL CHECK(direction IN ('out','in')),
 destination text NOT NULL,subject text NOT NULL DEFAULT '',body text NOT NULL,
 state text NOT NULL,provider_id text,created timestamptz NOT NULL DEFAULT now(),
 updated timestamptz NOT NULL DEFAULT now(),consented timestamptz,
 UNIQUE(firm,channel,provider_id), FOREIGN KEY(firm,item) REFERENCES loop_center.records(firm,id)
);
CREATE INDEX IF NOT EXISTS loop_messages_thread ON loop_center.messages(firm,item,created DESC);
CREATE INDEX IF NOT EXISTS loop_messages_recipient ON loop_center.messages(firm,channel,destination,created DESC);
CREATE TABLE IF NOT EXISTS loop_center.messaging_pilot(
 firm text PRIMARY KEY REFERENCES loop_center.firms(id),sms text,email text, inbound_email text
);
