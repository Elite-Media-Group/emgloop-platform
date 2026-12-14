// Owned Media (/app/admin/owned-media). The organization's read-only Google Analytics 4 connection.
//
// Guarded twice before any read: the ADMIN workspace, then `integrations:view` (Owner, Admin, Manager).
// Connecting and disconnecting additionally need `integrations:update` (Owner, Admin), enforced again by the
// service behind each route -- hiding a button is not access control.
//
// Everything shown traces to Google's live answer or to the stored connection row. A metric Google did not
// report is shown as not reported, never as 0. The callback URI shown is the exact one this deploy sends to
// Google, decided from Netlify build metadata (never the request Host), so it can be registered verbatim.

import { GOOGLE_ANALYTICS_SCOPE, GOOGLE_ANALYTICS_WINDOWS, isGoogleAnalyticsOutcome, parseGoogleAnalyticsPropertyName, parseGoogleAnalyticsWindow } from '@emgloop/shared';
import type { GoogleAnalyticsPropertiesResult, GoogleAnalyticsReportResult } from '@emgloop/database';

import { requirePermission } from '../../../../auth/guard';
import { viewerTime } from '../../../../time/viewer-time';
import { requireWorkspace } from '../../../../workspaces/guard';
import {
  OWNED_MEDIA_PATH,
  connectNeedsDatabaseAuthorization,
  googleAnalytics,
  googleAnalyticsDeployFacts,
  googleAnalyticsEnvironment,
} from '../../../../google-analytics/google-analytics-runtime';
import { Facts, LoopPage, PageHead, Panel, StateBlock, SummaryStrip } from '../../_loop-os/record';
import { num } from '../../_loop-os/format';
import { GA_FAILURE_MESSAGES, GA_OUTCOME_MESSAGES, originBasisText, overrideText } from './owned-media-copy';

export const dynamic = 'force-dynamic';

type Search = { ga?: string; property?: string; window?: string };

export default async function OwnedMediaPage({ searchParams }: { searchParams?: Search }) {
  await requireWorkspace('ADMIN');
  const session = await requirePermission('integrations', 'view');
  const time = viewerTime();
  const env = googleAnalyticsEnvironment();
  const service = googleAnalytics(env);
  const principal = { organizationId: session.organizationId, userId: session.userId, name: session.name };
  const status = await service.status(principal);

  const outcome = isGoogleAnalyticsOutcome(searchParams?.ga) ? searchParams!.ga : null;
  const selected = parseGoogleAnalyticsPropertyName(searchParams?.property);
  const window = parseGoogleAnalyticsWindow(searchParams?.window);
  const deploy = googleAnalyticsDeployFacts();

  let properties: GoogleAnalyticsPropertiesResult | null = null;
  let report: GoogleAnalyticsReportResult | null = null;
  if (status.permitted && status.connection) {
    try {
      properties = await service.properties(principal);
      if (selected && properties.ok) report = await service.report(principal, selected, window);
    } catch {
      properties = { ok: false, failure: 'REJECTED' };
    }
  }

  return (
    <LoopPage label="Owned Media">
      <PageHead
        trail={[{ label: 'Operations' }, { label: 'Owned Media' }]}
        title="Owned Media"
        subtitle="Google Analytics 4 for EMG-owned properties · read-only"
      />

      {outcome ? (
        <StateBlock
          kind={outcome === 'CONNECTED' || outcome === 'DISCONNECTED' ? 'attention' : 'error'}
          title={GA_OUTCOME_MESSAGES[outcome].title}
          body={GA_OUTCOME_MESSAGES[outcome].body}
          compact
        />
      ) : null}

      {!status.permitted ? (
        <StateBlock kind="denied" title="You can’t view this connection." body="Owned Media needs the Integrations view permission in this organization." />
      ) : (
        <>
          <Panel title="Google Analytics 4 connection" lead="One organization-owned, read-only credential (analytics.readonly). It is separate from every person’s Google Workspace connection.">
            <Facts
              rows={[
                { label: 'State', value: stateText(status.state, status.connection !== null) },
                { label: 'Configuration', value: env.state === 'CONFIGURED' ? 'Complete' : `${env.state === 'INVALID' ? 'Invalid' : 'Missing'}: ${env.problems.join(', ')}` },
                { label: 'Analytics account', value: env.state === 'CONFIGURED' ? `accounts/${env.accountId}` : null, unknownText: 'Not configured' },
                { label: 'Scope requested', value: GOOGLE_ANALYTICS_SCOPE },
                { label: 'Scope stored', value: status.connection ? status.connection.scopes.join(' ') || '—' : null, unknownText: 'No credential stored' },
                { label: 'Connected', value: status.connection?.connectedAt ? time.dateTime(status.connection.connectedAt) : null, unknownText: 'Never' },
                { label: 'Last successful read', value: status.connection?.lastSucceededAt ? time.dateTime(status.connection.lastSucceededAt) : null, unknownText: 'None yet' },
                { label: 'Last failure', value: status.connection?.lastFailureClass ? GA_FAILURE_MESSAGES[status.connection.lastFailureClass as keyof typeof GA_FAILURE_MESSAGES] ?? status.connection.lastFailureClass : null, unknownText: 'None' },
                { label: 'Callback this deploy sends', value: env.origin.ok ? <code>{env.origin.redirectUri}</code> : null, unknownText: 'Unavailable — connecting is refused' },
                { label: 'Callback decided from', value: env.origin.ok ? originBasisText(env.origin.basis) : env.origin.reason === 'UNTRUSTED_CONTEXT' ? 'This deploy context is not production or a deploy preview' : 'No trusted preview alias in this build' },
                { label: 'Redirect override', value: overrideText(env.origin.override) },
                { label: 'Deploy', value: `${deploy.context}${deploy.deployId ? ` · ${deploy.deployId}` : ''}${deploy.primeUrl ? ` · ${deploy.primeUrl}` : ''}` },
              ]}
            />
            {!env.origin.ok && env.origin.requiredSetting ? (
              <StateBlock
                kind="attention"
                title="This preview has no trusted alias in its build metadata."
                body={`To connect here, set ${env.origin.requiredSetting.key} for the ${env.origin.requiredSetting.context} context, scoped to branch “${env.origin.requiredSetting.branch}”, to ${env.origin.requiredSetting.value} — and register ${env.origin.requiredSetting.value}/api/integrations/google-analytics/callback on the Google OAuth client.`}
                compact
              />
            ) : null}
            {status.connection?.accountMismatch ? (
              <StateBlock kind="attention" title="The stored credential was granted for a different Analytics account." body="Reconnect to grant access for the configured account." compact />
            ) : null}
            <ConnectControls
              canManage={status.canManage}
              ready={status.configured}
              connected={status.connection !== null}
              needsDatabaseAuthorization={connectNeedsDatabaseAuthorization()}
            />
          </Panel>

          {status.connection ? (
            <Panel title="Properties" lead={env.state === 'CONFIGURED' ? `Every GA4 property in accounts/${env.accountId}, from Google’s Admin API.` : undefined}>
              {properties === null ? null : !properties.ok ? (
                <StateBlock kind="error" title="Loop could not list the GA4 properties." body={GA_FAILURE_MESSAGES[properties.failure] ?? 'Google did not answer as expected. This is a failure to read, not an empty account.'} />
              ) : properties.properties.length === 0 ? (
                <StateBlock kind="empty" title="No properties in this account." body="Google listed no GA4 properties the connected Google account can read in the configured account." />
              ) : (
                <>
                  {properties.truncated ? <p className="loop-panel__lead">Only the first pages were read; the list is incomplete.</p> : null}
                  <table className="loop-table" aria-label="GA4 properties">
                    <thead>
                      <tr><th>Property</th><th>Id</th><th>Time zone</th><th /></tr>
                    </thead>
                    <tbody>
                      {properties.properties.map((p) => (
                        <tr key={p.name} aria-current={p.name === selected ? 'true' : undefined}>
                          <td data-label="Property"><span className="loop-table__strong">{p.displayName}</span></td>
                          <td data-label="Id"><span className="loop-table__muted">{p.name}</span></td>
                          <td data-label="Time zone">{p.timeZone ?? <span className="loop-table__muted">Not reported</span>}</td>
                          <td data-label="Report">
                            <a className="loop-btn" href={`${OWNED_MEDIA_PATH}?property=${encodeURIComponent(p.name)}&window=${window}#report`}>
                              {p.name === selected ? 'Showing' : 'View report'}
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </Panel>
          ) : null}

          {selected && status.connection && properties?.ok ? (
            <section id="report">
              <Panel title="Report" lead="Complete days ending yesterday, in the property’s own time zone. GA4 may still revise the most recent days.">
                <nav aria-label="Reporting window" style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                  {Object.entries(GOOGLE_ANALYTICS_WINDOWS).map(([key, days]) => (
                    <a key={key} className={'loop-btn' + (key === window ? ' loop-btn--primary' : '')} aria-current={key === window ? 'true' : undefined} href={`${OWNED_MEDIA_PATH}?property=${encodeURIComponent(selected)}&window=${key}#report`}>
                      Last {days} days
                    </a>
                  ))}
                </nav>
                {report === null ? null : !report.ok ? (
                  <StateBlock kind="error" title="Loop could not read this report." body={GA_FAILURE_MESSAGES[report.failure] ?? 'Google did not answer as expected. This is a failure to read, not zero traffic.'} />
                ) : (
                  <>
                    <p className="loop-panel__lead">
                      <strong>{report.report.property.displayName}</strong> · {report.report.startDate} to {report.report.endDate} ({report.report.timeZone}) · read {time.dateTime(report.report.readAt)}
                    </p>
                    {report.report.summary.empty ? (
                      <StateBlock kind="empty" title="Google reported no data for this window." body="No row came back — the property may be new, untagged, or have had no traffic. This is not shown as zero." />
                    ) : (
                      <SummaryStrip
                        label="GA4 totals"
                        items={[
                          { label: 'Sessions', value: metric(report.report.summary.metrics.sessions), unknownText: 'Not reported' },
                          { label: 'Users', value: metric(report.report.summary.metrics.totalUsers), unknownText: 'Not reported' },
                          { label: 'Page views', value: metric(report.report.summary.metrics.screenPageViews), unknownText: 'Not reported' },
                        ]}
                      />
                    )}
                    <QualityNotes quality={report.report.summary.quality} />
                  </>
                )}
              </Panel>
            </section>
          ) : null}
        </>
      )}
    </LoopPage>
  );
}

function metric(value: number | null): string | null {
  return value === null ? null : num(value);
}

function stateText(state: string, hasCredential: boolean): string {
  if (!hasCredential) return state === 'REVOKED' ? 'Disconnected — no credential stored' : 'Not connected';
  switch (state) {
    case 'CONNECTED':
      return 'Connected — last read succeeded';
    case 'FAILING':
      return 'Connected, but the last read failed';
    case 'PENDING_FIRST_READ':
      return 'Credential stored — no read yet';
    case 'BACKING_OFF':
      return 'Backing off after failures';
    default:
      return 'Credential stored — no successful read yet';
  }
}

function QualityNotes({ quality }: { quality: { thresholded: boolean | null; rolledUp: boolean | null; sampled: boolean | null; emptyReason: string | null } }) {
  const notes = [
    quality.thresholded ? 'Google applied thresholding: some data is withheld to protect privacy.' : null,
    quality.sampled ? 'Google sampled this report.' : null,
    quality.rolledUp ? 'Some rows were folded into “(other)”.' : null,
    quality.emptyReason ? `Google’s empty reason: ${quality.emptyReason}.` : null,
  ].filter((n): n is string => n !== null);
  return notes.length ? (
    <ul className="loop-panel__lead">
      {notes.map((n) => <li key={n}>{n}</li>)}
    </ul>
  ) : null;
}

function ConnectControls(props: { canManage: boolean; ready: boolean; connected: boolean; needsDatabaseAuthorization: boolean }) {
  if (!props.canManage) {
    return <p className="loop-panel__lead">Only an Owner or Admin can connect or disconnect Google Analytics.</p>;
  }
  if (!props.ready) {
    return <p className="loop-panel__lead">Connecting is unavailable on this deploy until the configuration and callback above are complete.</p>;
  }
  return (
    <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
      <form method="post" action="/api/integrations/google-analytics/connect" style={{ display: 'grid', gap: 8 }}>
        {props.needsDatabaseAuthorization ? (
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <input type="checkbox" name="authorizeDatabaseWrite" value="yes" required />
            <span>
              I authorize this non-production deploy to store the organization’s encrypted GA4 credential in the database it is connected to.
              On this project that database is shared with production.
            </span>
          </label>
        ) : null}
        <div>
          <button className="loop-btn loop-btn--primary" type="submit">
            {props.connected ? 'Reconnect Google Analytics (read-only)' : 'Connect Google Analytics (read-only)'}
          </button>
        </div>
      </form>
      {props.connected ? (
        <form method="post" action="/api/integrations/google-analytics/disconnect">
          <button className="loop-btn" type="submit">Disconnect</button>
          <p className="loop-panel__lead">
            Disconnecting deletes Loop’s copy of the credential. It does not revoke the grant at Google, because the same Google client also serves
            Google Workspace connections and a Google revoke would end those too.
          </p>
        </form>
      ) : null}
    </div>
  );
}
