/* EMG Consumer Platform / consumer only. Provision the pets_newsletter_writer role separately with a generated password. */
CREATE SCHEMA pets_newsletter;

CREATE TABLE pets_newsletter.subscribers (
 email text PRIMARY KEY CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
 consent_version text NOT NULL,
 source_path text NOT NULL CHECK (length(source_path) BETWEEN 1 AND 240),
 subscribed_at timestamptz NOT NULL DEFAULT now(),
 unsubscribed_at timestamptz
);

CREATE FUNCTION pets_newsletter.opt_in(p_email text, p_path text) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $fn$
 DECLARE active boolean;
 BEGIN
  INSERT INTO pets_newsletter.subscribers (email, consent_version, source_path)
  VALUES (p_email, 'pets-newsletter-email-v1', p_path) ON CONFLICT (email) DO NOTHING;
  SELECT unsubscribed_at IS NULL INTO active FROM pets_newsletter.subscribers WHERE email = p_email;
  RETURN active;
 END
 $fn$;

REVOKE ALL ON FUNCTION pets_newsletter.opt_in(text,text) FROM PUBLIC;

GRANT USAGE ON SCHEMA pets_newsletter TO pets_newsletter_writer;

GRANT EXECUTE ON FUNCTION pets_newsletter.opt_in(text,text) TO pets_newsletter_writer;
