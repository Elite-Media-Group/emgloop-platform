/* EMG Consumer Platform / consumer only. Provision csh_newsletter_writer separately as a restricted LOGIN role with a generated password; never commit credentials. */
CREATE SCHEMA csh_newsletter;

CREATE TABLE csh_newsletter.subscribers (email text PRIMARY KEY CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254), consent_version text NOT NULL, source_path text NOT NULL CHECK (source_path = '/'), subscribed_at timestamptz NOT NULL DEFAULT now(), unsubscribed_at timestamptz);

CREATE FUNCTION csh_newsletter.opt_in(p_email text, p_path text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $fn$ DECLARE active boolean; BEGIN IF p_path <> '/' OR p_email IS NULL OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RETURN false; END IF; INSERT INTO csh_newsletter.subscribers (email, consent_version, source_path) VALUES (p_email, 'csh-newsletter-email-v1', p_path) ON CONFLICT (email) DO NOTHING; SELECT unsubscribed_at IS NULL INTO active FROM csh_newsletter.subscribers WHERE email = p_email; RETURN active; END $fn$;

REVOKE ALL ON SCHEMA csh_newsletter FROM PUBLIC;

REVOKE ALL ON FUNCTION csh_newsletter.opt_in(text,text) FROM PUBLIC;

GRANT USAGE ON SCHEMA csh_newsletter TO csh_newsletter_writer;

GRANT EXECUTE ON FUNCTION csh_newsletter.opt_in(text,text) TO csh_newsletter_writer;
