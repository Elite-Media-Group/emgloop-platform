// Owned Media (/app/admin/owned-media). The organization's read-only Google Analytics 4 and Google Search Console
// connections (two separate credentials), and the per-property AI website reviews built on them (2026-12-14/15).
//
// GA4 AND SEARCH CONSOLE ARE INTERNAL EVIDENCE ONLY. This page shows each connection's health and credential state,
// and for Search Console whether each registered property's recorded site is readable through the connected account
// (exact match on Google's live Sites list) -- but no property browser and no raw metrics: report readers see
// per-property reviews (./[key]), whose evidence is cited by reference and time window, never as a dashboard.
//
// Guarded twice before any read: the ADMIN workspace, then `integrations:view` (Owner, Admin, Manager).
// Connecting and disconnecting additionally need `integrations:update` (Owner, Admin), enforced again by the
// service behind each route -- hiding a button is not access control.
//
// Everything shown traces to the stored connection row, the website-property registry or a stored review. The
// callback URI shown is the exact one this deploy sends to
// Google, decided from Netlify build metadata (never the request Host), so it can be registered verbatim.

import { GOOGLE_ANALYTICS_SCOPE, GOOGLE_SEARCH_CONSOLE_SCOPE, isGoogleAnalyticsOutcome, isGoogleSearchConsoleOutcome } from '@emgloop/shared';

import { requirePermission } from '../../../../auth/guard';
import { viewerTime } from '../../../../time/viewer-time';
import { requireWorkspace } from '../../../../workspaces/guard';
import {
  connectNeedsDatabaseAuthorization,
  googleAnalytics,
  googleAnalyticsDeployFacts,
  googleAnalyticsEnvironment,
} from '../../../../google-analytics/google-analytics-runtime';
import { Facts, LoopPage, PageHead, Panel, StateBlock } from '../../_loop-os/record';
import { googleSearchConsole, googleSearchConsoleEnvironment } from '../../../../google-search-console/google-search-console-runtime';
import { ownedMedia } from '../../../../owned-media/owned-media-runtime';
import { ReviewList } from './review-list';
import { GA_FAILURE_MESSAGES, GA_OUTCOME_MESSAGES, GSC_FAILURE_MESSAGES, GSC_OUTCOME_MESSAGES, originBasisText, overrideText, searchConsoleBindingText } from './owned-media-copy';

export const dynamic = 'force-dynamic';

type Search = { ga?: string; gsc?: string };

export default async function OwnedMediaPage({ searchParams }: { searchParams?: Search }) {
  await requireWorkspace('ADMIN');
  const session = await requirePermission('integrations', 'view');
  const time = viewerTime();
  const env = googleAnalyticsEnvironment();
  const service = googleAnalytics(env);
  const principal = { organizationId: session.organizationId, userId: session.userId, name: session.name };
  const status = await service.status(principal);

  const outcome = isGoogleAnalyticsOutcome(searchParams?.ga) ? searchParams!.ga : null;
  const gscOutcome = isGoogleSearchConsoleOutcome(searchParams?.gsc) ? searchParams!.gsc : null;
  const deploy = googleAnalyticsDeployFacts();
  const reviews = status.permitted ? await ownedMedia(session.organizationId).overview(principal) : null;
  const gscEnv = googleSearchConsoleEnvironment();
  const gsc = googleSearchConsole(gscEnv);
  const gscStatus = await gsc.status(principal);
  // One live Sites list read, only while a credential is stored: each registered binding is checked by exact match.
  const gscBindings = gscStatus.permitted && gscStatus.connection ? await gsc.bindings(principal) : null;

  return (
    <LoopPage label="Owned Media">
      <PageHead
        trail={[{ label: 'Operations' }, { label: 'Owned Media' }]}
        title="Owned Media"
        subtitle="AI website reviews for EMG-owned properties · GA4 and Search Console connection health"
      />

      {outcome ? (
        <StateBlock
          kind={outcome === 'CONNECTED' || outcome === 'DISCONNECTED' ? 'attention' : 'error'}
          title={GA_OUTCOME_MESSAGES[outcome].title}
          body={GA_OUTCOME_MESSAGES[outcome].body}
          compact
        />
      ) : null}
      {gscOutcome ? (
        <StateBlock
          kind={gscOutcome === 'CONNECTED' || gscOutcome === 'DISCONNECTED' ? 'attention' : 'error'}
          title={GSC_OUTCOME_MESSAGES[gscOutcome].title}
          body={GSC_OUTCOME_MESSAGES[gscOutcome].body}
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
              kind={GA4_CONTROLS}
              canManage={status.canManage}
              ready={status.configured}
              connected={status.connection !== null}
              needsDatabaseAuthorization={connectNeedsDatabaseAuthorization()}
            />
          </Panel>

          {gscStatus.permitted ? (
            <section id="search-console">
              <Panel
                title="Google Search Console connection"
                lead="A second organization-owned, read-only credential (webmasters.readonly), separate from GA4 and from every person’s Google Workspace connection. Reviews use it for Google Search clicks, impressions, CTR and position of each property’s own registered site — never as answer-engine visibility."
              >
                <Facts
                  rows={[
                    { label: 'State', value: stateText(gscStatus.state, gscStatus.connection !== null) },
                    { label: 'Configuration', value: gscEnv.state === 'CONFIGURED' ? 'Complete (shared Google client; key derived from the GA4 key material)' : `${gscEnv.state === 'INVALID' ? 'Invalid' : 'Missing'}: ${gscEnv.problems.join(', ')}` },
                    { label: 'Scope requested', value: GOOGLE_SEARCH_CONSOLE_SCOPE },
                    { label: 'Scope stored', value: gscStatus.connection ? gscStatus.connection.scopes.join(' ') || '—' : null, unknownText: 'No credential stored' },
                    { label: 'Connected', value: gscStatus.connection?.connectedAt ? time.dateTime(gscStatus.connection.connectedAt) : null, unknownText: 'Never' },
                    { label: 'Last successful read', value: gscStatus.connection?.lastSucceededAt ? time.dateTime(gscStatus.connection.lastSucceededAt) : null, unknownText: 'None yet' },
                    { label: 'Last failure', value: gscStatus.connection?.lastFailureClass ? GSC_FAILURE_MESSAGES[gscStatus.connection.lastFailureClass as keyof typeof GSC_FAILURE_MESSAGES] ?? gscStatus.connection.lastFailureClass : null, unknownText: 'None' },
                    { label: 'Callback this deploy sends', value: gscEnv.origin.ok ? <code>{gscEnv.origin.redirectUri}</code> : null, unknownText: 'Unavailable — connecting is refused' },
                    { label: 'Callback decided from', value: gscEnv.origin.ok ? originBasisText(gscEnv.origin.basis) : gscEnv.origin.reason === 'UNTRUSTED_CONTEXT' ? 'This deploy context is not production or a deploy preview' : 'No trusted preview alias in this build' },
                  ]}
                />
                {gscBindings ? (
                  <>
                    <h3 className="loop-panel__title">Registered site bindings</h3>
                    {!gscBindings.ok ? (
                      <StateBlock kind="error" title="The Sites list could not be read." body={GSC_FAILURE_MESSAGES[gscBindings.failure as keyof typeof GSC_FAILURE_MESSAGES] ?? gscBindings.failure} compact />
                    ) : null}
                    <Facts
                      rows={gscBindings.bindings.map((b) => ({
                        label: b.propertyLabel ?? b.propertyKey,
                        value: b.siteUrl ? <span><code>{b.siteUrl}</code> · {gscBindings.ok ? searchConsoleBindingText(b.state, b.permissionLevel) : 'Not checked'}</span> : searchConsoleBindingText('NOT_BOUND', null),
                      }))}
                    />
                    <p className="loop-panel__lead">
                      Only the exact site recorded on a property is ever read. Loop does not match sites by similarity and does not list other sites the
                      connected account can see.
                    </p>
                  </>
                ) : null}
                <ConnectControls
                  kind={GSC_CONTROLS}
                  canManage={gscStatus.canManage}
                  ready={gscStatus.configured}
                  connected={gscStatus.connection !== null}
                  needsDatabaseAuthorization={connectNeedsDatabaseAuthorization()}
                />
              </Panel>
            </section>
          ) : null}

          {reviews ? <ReviewList result={reviews} /> : null}
        </>
      )}
    </LoopPage>
  );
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

const GA4_CONTROLS = {
  name: 'Google Analytics',
  credential: 'GA4 credential',
  connectPath: '/api/integrations/google-analytics/connect',
  disconnectPath: '/api/integrations/google-analytics/disconnect',
  sharedNote: 'the same Google client also serves Google Workspace and Search Console connections and a Google revoke would end those too',
} as const;

const GSC_CONTROLS = {
  name: 'Google Search Console',
  credential: 'Search Console credential',
  connectPath: '/api/integrations/google-search-console/connect',
  disconnectPath: '/api/integrations/google-search-console/disconnect',
  sharedNote: 'the same Google client also serves Google Workspace and GA4 connections and a Google revoke would end those too',
} as const;

type ControlsKind = { readonly name: string; readonly credential: string; readonly connectPath: string; readonly disconnectPath: string; readonly sharedNote: string };

function ConnectControls(props: { kind: ControlsKind; canManage: boolean; ready: boolean; connected: boolean; needsDatabaseAuthorization: boolean }) {
  const k = props.kind;
  if (!props.canManage) {
    return <p className="loop-panel__lead">Only an Owner or Admin can connect or disconnect {k.name}.</p>;
  }
  if (!props.ready) {
    return <p className="loop-panel__lead">Connecting is unavailable on this deploy until the configuration and callback above are complete.</p>;
  }
  return (
    <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
      <form method="post" action={k.connectPath} style={{ display: 'grid', gap: 8 }}>
        {props.needsDatabaseAuthorization ? (
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <input type="checkbox" name="authorizeDatabaseWrite" value="yes" required />
            <span>
              I authorize this non-production deploy to store the organization’s encrypted {k.credential} in the database it is connected to.
              On this project that database is shared with production.
            </span>
          </label>
        ) : null}
        <div>
          <button className="loop-btn loop-btn--primary" type="submit">
            {props.connected ? `Reconnect ${k.name} (read-only)` : `Connect ${k.name} (read-only)`}
          </button>
        </div>
      </form>
      {props.connected ? (
        <form method="post" action={k.disconnectPath}>
          <button className="loop-btn" type="submit">Disconnect</button>
          <p className="loop-panel__lead">
            Disconnecting deletes Loop’s copy of the credential. It does not revoke the grant at Google, because {k.sharedNote}.
          </p>
        </form>
      ) : null}
    </div>
  );
}
