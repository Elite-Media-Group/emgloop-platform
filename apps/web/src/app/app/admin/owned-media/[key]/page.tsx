// Owned Media · one property's AI website review (/app/admin/owned-media/<key>).
//
// Guarded twice before any read: the ADMIN workspace, then `integrations:view`. Running a review, verifying the
// repository mapping, and creating, editing, approving and opening a change need `integrations:update`, re-checked
// by the service behind every action -- the forms below are only shown to people who hold it.
//
// Everything shown traces to the property registry, the repository mapping or a stored review. Evidence is shown
// by reference and time window; GA4 and Search Console values are never stored or displayed as metrics (only what
// the review's own text states). Gaps are Loop's, not the model's.

import { notFound } from 'next/navigation';
import { isWebPropertyKey, isOwnedMediaTestPath } from '@emgloop/shared';
import { proposalEdits, reviewAnswer, type OwnedMediaEvidenceRef, type OwnedMediaGap, type OwnedMediaSourcePin } from '@emgloop/database';
import type { OwnedMediaChangeProposal, OwnedMediaReview } from '@prisma/client';

import { requirePermission } from '../../../../../auth/guard';
import { viewerTime } from '../../../../../time/viewer-time';
import { requireWorkspace } from '../../../../../workspaces/guard';
import { ownedMedia, ownedMediaNeedsDatabaseAuthorization, ownedMediaSetup } from '../../../../../owned-media/owned-media-runtime';
import { approveProposalAction, createProposalAction, editProposalAction, openPullRequestAction, runReviewAction, verifyRepositoryAction } from '../../../../../owned-media/actions';
import { Facts, LoopPage, PageHead, Panel, StateBlock } from '../../../_loop-os/record';
import { mappingStateText, outcomeView, proposalStateText } from '../owned-media-review-copy';

export const dynamic = 'force-dynamic';

export default async function OwnedMediaPropertyPage({ params, searchParams }: { params: { key: string }; searchParams?: { om?: string } }) {
  await requireWorkspace('ADMIN');
  const session = await requirePermission('integrations', 'view');
  if (!isWebPropertyKey(params.key)) notFound();
  const principal = { organizationId: session.organizationId, userId: session.userId, name: session.name };
  const service = ownedMedia(session.organizationId);
  const detail = await service.detail(principal, params.key);
  const time = viewerTime();
  const setup = ownedMediaSetup();
  const outcome = outcomeView(searchParams?.om);
  const needsAuth = ownedMediaNeedsDatabaseAuthorization();

  if (!detail.ok) {
    if (detail.failure === 'NOT_FOUND') notFound();
    return (
      <LoopPage label="Owned Media review">
        <PageHead trail={[{ label: 'Operations' }, { label: 'Owned Media', href: '/app/admin/owned-media' }, { label: params.key }]} title="Website review" />
        <StateBlock kind={detail.failure === 'NOT_PERMITTED' ? 'denied' : 'unavailable'} title={detail.failure === 'SCHEMA_MISSING' ? 'Owned Media reviews are not migrated yet.' : 'This review is unavailable.'} body={detail.failure === 'SCHEMA_MISSING' ? 'Migration 20261214230000_owned_media_reviews must be applied by the Deploy Prisma Migrations workflow before reviews, mappings or proposals can be stored.' : 'Reading reviews needs the Integrations view permission.'} />
      </LoopPage>
    );
  }

  const { property, repository, reviews, proposals, canManage } = detail.value;
  const latest = reviews.find((r) => r.state === 'COMPLETED') ?? null;
  const attempts = reviews.filter((r) => r !== latest).slice(0, 5);
  const audits = new Map(await Promise.all(proposals.map(async (p) => [p.id, await service.proposalAudit(principal, p.id)] as const)));
  const aiReady = setup.aiActivatedFor(session.organizationId);

  return (
    <LoopPage label="Owned Media review">
      <PageHead
        trail={[{ label: 'Operations' }, { label: 'Owned Media', href: '/app/admin/owned-media' }, { label: property.label ?? property.primaryDomain }]}
        title={property.label ?? property.primaryDomain}
        subtitle={`${property.primaryDomain} · SEO and AEO website review`}
      />

      {outcome ? <StateBlock kind={outcome.kind} title={outcome.title} body={outcome.body} compact /> : null}

      <Panel title="Evidence and setup" lead="What this review can and cannot rest on. Anything missing is listed as a gap in every review, never filled in.">
        <Facts
          rows={[
            { label: 'Lifecycle', value: property.lifecycle },
            { label: 'GA4 evidence', value: property.ga4PropertyId ? (setup.ga4Configured ? 'Bound in the registry · read through the organization’s read-only GA4 connection' : 'Bound in the registry · GA4 is not configured on this deploy') : null, unknownText: 'No GA4 property bound in the registry' },
            { label: 'Google Search evidence', value: property.searchConsoleSiteUrl ? <span><code>{property.searchConsoleSiteUrl}</code> · {setup.searchConsoleConfigured ? 'read through the organization’s read-only Search Console connection, only if the connected account can read this exact site (checked on Owned Media and at every review)' : 'Search Console is not configured on this deploy'}</span> : null, unknownText: 'No Search Console site bound in the registry — rankings, impressions and CTR are never claimed' },
            { label: 'Bing evidence', value: 'Not connected — Loop has no Bing Webmaster connector' },
            { label: 'AEO measurement', value: 'Not connected — no query tests, citation observations or AI referral source. Google Search data is not answer-engine visibility; AEO findings rest on source review' },
            { label: 'Repository', value: repository ? `${repository.owner}/${repository.name} · base ${repository.baseBranch}` : null, unknownText: 'None mapped — record one with the Register Property Repository workflow' },
            { label: 'Mapping state', value: `${mappingStateText(repository?.state)}${repository?.verifiedAt ? ` · ${time.dateTime(repository.verifiedAt)}` : ''}${repository?.lastFailureClass ? ` · last failure ${repository.lastFailureClass}` : ''}` },
            { label: 'GitHub App', value: setup.github.state === 'CONFIGURED' ? 'Configured on this deploy' : `${setup.github.state === 'INVALID' ? 'Invalid' : 'Missing'}: ${setup.github.problems.join(', ')}` },
            { label: 'AI review task', value: aiReady ? `Activated (${setup.ai.taskId})` : `Not activated for this organization (${setup.ai.taskId}${setup.ai.enabled ? '' : '; runtime off'})` },
            { label: 'Draft pull requests', value: setup.externalWrites ? 'Allowed after approval (production deploy)' : `Disabled on this ${setup.deployContext} deploy — previews never write to GitHub` },
          ]}
        />
        {canManage ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 12 }}>
            {repository && setup.github.state === 'CONFIGURED' ? (
              <form action={verifyRepositoryAction}>
                <input type="hidden" name="property" value={property.key} />
                {needsAuth ? <DbAuth /> : null}
                <button className="loop-btn" type="submit">{repository.state === 'VERIFIED' ? 'Re-verify repository' : 'Verify repository'}</button>
              </form>
            ) : null}
            <form action={runReviewAction}>
              <input type="hidden" name="property" value={property.key} />
              {needsAuth ? <DbAuth /> : null}
              <button className="loop-btn loop-btn--primary" type="submit" disabled={!aiReady}>Run AI review</button>
              {!aiReady ? <p className="loop-panel__lead">Unavailable until the governed AI task is activated for this organization.</p> : null}
            </form>
          </div>
        ) : (
          <p className="loop-panel__lead">Only an Owner or Admin can run reviews, verify repositories or approve changes.</p>
        )}
      </Panel>

      <section id="review">
        {latest ? (
          <ReviewView review={latest} canManage={canManage} needsAuth={needsAuth} propertyKey={property.key} />
        ) : (
          <Panel title="Review">
            <StateBlock kind="empty" title="No completed review yet." body="Run a review once evidence is available. A review is only produced when GA4 aggregates, Search Console evidence or verified source can be read." />
          </Panel>
        )}
        {attempts.length ? (
          <Panel title="Earlier attempts">
            <ul className="loop-panel__lead">
              {attempts.map((r) => (
                <li key={r.id}>{time.dateTime(r.createdAt)} · {r.state === 'COMPLETED' ? 'Completed' : `Not produced (${r.outcomeCode ?? 'unknown'})`}</li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </section>

      <Panel title="Change proposals" lead="Editable changes from recommendations. Approval covers one exact revision, repository and base commit; any edit or a moved base needs approval again. Opening creates a draft pull request on a new branch — never a merge or deploy.">
        {proposals.length === 0 ? (
          <StateBlock kind="empty" title="No change proposals yet." body="Create one from a recommendation in the review above." compact />
        ) : (
          proposals.map((p) => <ProposalView key={p.id} p={p} propertyKey={property.key} canManage={canManage} needsAuth={needsAuth} externalWrites={setup.externalWrites} audit={audits.get(p.id) ?? []} />)
        )}
      </Panel>
    </LoopPage>
  );
}

function DbAuth() {
  return (
    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 8 }}>
      <input type="checkbox" name="authorizeDatabaseWrite" value="yes" required />
      <span className="loop-panel__lead">I authorize this non-production deploy to write to the database it is connected to (shared with production).</span>
    </label>
  );
}

function ReviewView({ review, canManage, needsAuth, propertyKey }: { review: OwnedMediaReview; canManage: boolean; needsAuth: boolean; propertyKey: string }) {
  const time = viewerTime();
  const answer = reviewAnswer(review);
  const evidence = (Array.isArray(review.evidence) ? review.evidence : []) as unknown as OwnedMediaEvidenceRef[];
  const gaps = (Array.isArray(review.gaps) ? review.gaps : []) as unknown as OwnedMediaGap[];
  const pin = review.sourcePin as OwnedMediaSourcePin | null;
  const byRef = new Map(evidence.map((e) => [e.ref, e]));
  const cite = (refs: readonly string[]) => (
    <ul className="loop-panel__lead" style={{ margin: '4px 0 0' }}>
      {refs.map((r) => {
        const e = byRef.get(r);
        return <li key={r}>{e ? `${e.label}${e.window ? ` · ${e.window}` : ''}${e.status === 'TRUNCATED' ? ' · truncated' : ''}` : r}</li>;
      })}
    </ul>
  );
  if (!answer) return <Panel title="Review"><StateBlock kind="error" title="This review could not be read." body="The stored answer is not in the expected shape." /></Panel>;
  return (
    <>
      <Panel title="Review" lead={`Produced ${time.dateTime(review.createdAt)} by the governed AI runtime${review.aiInvocationId ? ` · invocation ${review.aiInvocationId}` : ''}${pin ? ` · source ${pin.owner}/${pin.name}@${pin.sha.slice(0, 12)}` : ' · no source reviewed'}.`}>
        <p>{answer.summary}</p>
        <h3 className="loop-panel__title">Findings</h3>
        {answer.findings.length === 0 ? <p className="loop-panel__lead">No findings.</p> : (
          <ol>
            {answer.findings.map((f) => (
              <li key={f.id} id={`finding-${f.id}`} style={{ marginBottom: 12 }}>
                <span className={`loop-chip ${f.severity === 'HIGH' ? 'crit' : f.severity === 'MEDIUM' ? 'warn' : 'info'}`}>{f.area} · {f.severity}</span>{' '}
                <strong>{f.title}</strong>
                <p style={{ margin: '4px 0' }}>{f.detail}</p>
                {cite(f.evidenceRefs)}
              </li>
            ))}
          </ol>
        )}
        <h3 className="loop-panel__title">Recommendations</h3>
        {answer.recommendations.length === 0 ? <p className="loop-panel__lead">No recommendations.</p> : (
          <ol>
            {answer.recommendations.map((r) => (
              <li key={r.id} style={{ marginBottom: 16 }}>
                <span className="loop-chip info">{r.area}</span> <strong>{r.title}</strong>
                <p style={{ margin: '4px 0' }}>{r.rationale}</p>
                {r.findingIds.length ? <p className="loop-panel__lead">Addresses: {r.findingIds.join(', ')}</p> : null}
                {cite(r.evidenceRefs)}
                {r.edits.length ? (
                  <details>
                    <summary>{r.edits.length} proposed edit(s){r.edits.some((e) => isOwnedMediaTestPath(e.path)) ? ' · includes a test' : ' · no test yet'}</summary>
                    {r.edits.map((e, i) => <EditPreview key={i} index={i} edit={e} />)}
                  </details>
                ) : <p className="loop-panel__lead">No exact edit proposed.</p>}
                {canManage && pin ? (
                  <form action={createProposalAction} style={{ marginTop: 8 }}>
                    <input type="hidden" name="property" value={propertyKey} />
                    <input type="hidden" name="review" value={review.id} />
                    <input type="hidden" name="recommendation" value={r.id} />
                    {needsAuth ? <DbAuth /> : null}
                    <button className="loop-btn" type="submit">Create change proposal</button>
                  </form>
                ) : null}
              </li>
            ))}
          </ol>
        )}
        {answer.limitations.length ? (
          <>
            <h3 className="loop-panel__title">Limitations stated by the review</h3>
            <ul className="loop-panel__lead">{answer.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
          </>
        ) : null}
      </Panel>
      <Panel title="Evidence used" lead="By reference and time window. GA4 values are read live for the review and are not stored or shown.">
        <table className="loop-table" aria-label="Evidence">
          <thead><tr><th>Evidence</th><th>Kind</th><th>Window</th></tr></thead>
          <tbody>
            {evidence.map((e) => (
              <tr key={e.ref}><td data-label="Evidence">{e.label}</td><td data-label="Kind">{e.kind.replace(/_/g, ' ').toLowerCase()}</td><td data-label="Window">{e.window ?? '—'}{e.status === 'TRUNCATED' ? ' · truncated' : ''}</td></tr>
            ))}
          </tbody>
        </table>
        {pin ? <p className="loop-panel__lead">Pinned to {pin.owner}/{pin.name} at {pin.sha} on {pin.baseBranch}. {pin.files.length} file(s) read; {pin.excludedSecret} secret-like file(s) and {pin.excludedOther} other file(s) excluded{pin.treeTruncated ? '; GitHub truncated the file listing' : ''}.</p> : null}
      </Panel>
      <Panel title="Evidence gaps" lead="Computed by Loop for this review.">
        <ul>{gaps.map((g) => <li key={g.code}>{g.text}</li>)}</ul>
      </Panel>
    </>
  );
}

function EditPreview({ index, edit }: { index: number; edit: { path: string; find: string; replace: string } }) {
  return (
    <div style={{ margin: '8px 0' }}>
      <p className="loop-panel__lead">Edit {index + 1}: <code>{edit.path}</code>{edit.find === '' ? ' (new file)' : ''}{isOwnedMediaTestPath(edit.path) ? ' · test' : ''}</p>
      {edit.find ? <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 200, overflow: 'auto' }}>{`- ${edit.find}`}</pre> : null}
      <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 240, overflow: 'auto' }}>{`+ ${edit.replace}`}</pre>
    </div>
  );
}

function ProposalView(props: { p: OwnedMediaChangeProposal; propertyKey: string; canManage: boolean; needsAuth: boolean; externalWrites: boolean; audit: { action: string; createdAt: Date; userId: string | null }[] }) {
  const { p, propertyKey, canManage, needsAuth } = props;
  const time = viewerTime();
  const edits = proposalEdits(p);
  const rows = [...edits, { path: '', find: '', replace: '' }];
  const editable = canManage && ['DRAFT', 'APPROVED', 'FAILED'].includes(p.state);
  return (
    <article id={`proposal-${p.id}`} style={{ borderTop: '1px solid var(--loop-line)', paddingTop: 12, marginTop: 12 }}>
      <h3 className="loop-panel__title">{p.title}</h3>
      <Facts
        rows={[
          { label: 'Status', value: proposalStateText(p.state) },
          { label: 'Revision', value: String(p.revision) },
          { label: 'Repository and base', value: `${p.repositoryOwner}/${p.repositoryName} · ${p.baseBranch} @ ${p.baseSha}` },
          { label: 'Change hash', value: <code>{p.changeHash}</code> },
          { label: 'Approval', value: p.approvedAt && p.approvedRevision === p.revision ? `Approved ${time.dateTime(p.approvedAt)} for revision ${p.approvedRevision}` : null, unknownText: 'Not approved' },
          { label: 'Pull request', value: p.pullRequestUrl ? <a href={p.pullRequestUrl} rel="noreferrer noopener" target="_blank">Draft #{p.pullRequestNumber}</a> : null, unknownText: 'None' },
          { label: 'Last problem', value: p.lastFailureClass, unknownText: 'None' },
          { label: 'Tests in change', value: edits.some((e) => isOwnedMediaTestPath(e.path)) ? edits.filter((e) => isOwnedMediaTestPath(e.path)).map((e) => e.path).join(', ') : null, unknownText: 'None — a test edit is required before approval' },
        ]}
      />
      <details>
        <summary>Description and {edits.length} edit(s)</summary>
        <pre style={{ whiteSpace: 'pre-wrap' }}>{p.body}</pre>
        {edits.map((e, i) => <EditPreview key={i} index={i} edit={e} />)}
      </details>

      {editable ? (
        <details>
          <summary>Edit this change (creates a new revision and clears approval)</summary>
          <form action={editProposalAction} style={{ display: 'grid', gap: 10, marginTop: 8 }}>
            <input type="hidden" name="property" value={propertyKey} />
            <input type="hidden" name="proposal" value={p.id} />
            <input type="hidden" name="revision" value={p.revision} />
            <label className="loop-field">Title<input className="loop-input" name="title" defaultValue={p.title} maxLength={200} required /></label>
            <label className="loop-field">Description<textarea className="loop-textarea" name="body" defaultValue={p.body} rows={5} maxLength={6000} /></label>
            {rows.map((e, i) => (
              <fieldset key={i} style={{ border: '1px solid var(--loop-line)', padding: 8 }}>
                <legend>{e.path ? `Edit ${i + 1}` : 'Add an edit'}</legend>
                <label className="loop-field">Path<input className="loop-input" name={`edit.${i}.path`} defaultValue={e.path} placeholder="e.g. public/robots.txt or tests/seo.test.ts" /></label>
                <label className="loop-field">Exact text to replace (empty creates a new file)<textarea className="loop-textarea" name={`edit.${i}.find`} defaultValue={e.find} rows={3} /></label>
                <label className="loop-field">Replacement<textarea className="loop-textarea" name={`edit.${i}.replace`} defaultValue={e.replace} rows={4} /></label>
                {e.path ? <label><input type="checkbox" name={`edit.${i}.remove`} value="yes" /> Remove this edit</label> : null}
              </fieldset>
            ))}
            <label><input type="checkbox" name="rebase" value="yes" /> Re-pin to the base branch’s current head</label>
            {needsAuth ? <DbAuth /> : null}
            <div><button className="loop-btn" type="submit">Save as revision {p.revision + 1}</button></div>
          </form>
        </details>
      ) : null}

      {canManage && (p.state === 'DRAFT' || p.state === 'FAILED') ? (
        <form action={approveProposalAction} style={{ marginTop: 10 }}>
          <input type="hidden" name="property" value={propertyKey} />
          <input type="hidden" name="proposal" value={p.id} />
          <input type="hidden" name="revision" value={p.revision} />
          <input type="hidden" name="hash" value={p.changeHash} />
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <input type="checkbox" name="confirm" value="yes" required />
            <span>I approve exactly revision {p.revision} (change {p.changeHash.slice(0, 16)}) to {p.repositoryOwner}/{p.repositoryName}, based on {p.baseBranch} at {p.baseSha.slice(0, 12)}.</span>
          </label>
          {needsAuth ? <DbAuth /> : null}
          <button className="loop-btn loop-btn--primary" type="submit">Approve this change</button>
        </form>
      ) : null}

      {canManage && p.state === 'APPROVED' ? (
        props.externalWrites ? (
          <form action={openPullRequestAction} style={{ marginTop: 10 }}>
            <input type="hidden" name="property" value={propertyKey} />
            <input type="hidden" name="proposal" value={p.id} />
            <input type="hidden" name="revision" value={p.revision} />
            <input type="hidden" name="hash" value={p.changeHash} />
            <button className="loop-btn loop-btn--primary" type="submit">Open draft pull request</button>
          </form>
        ) : (
          <p className="loop-panel__lead">Approved. Draft pull requests can only be opened from the production deploy.</p>
        )
      ) : null}

      {props.audit.length ? (
        <details>
          <summary>Audit trail</summary>
          <ul className="loop-panel__lead">{props.audit.map((a, i) => <li key={i}>{time.dateTime(a.createdAt)} · {a.action.replace('owned_media.proposal.', '').replace(/_/g, ' ')}</li>)}</ul>
        </details>
      ) : null}
    </article>
  );
}
