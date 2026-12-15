// Owned Media: the organization's registered website properties and the state of each one's AI review. Server
// component. Every value comes from the property registry, the repository mapping or a stored review.

import type { OwnedMediaService } from '@emgloop/database';

import { viewerTime } from '../../../../time/viewer-time';
import { Panel, StateBlock } from '../../_loop-os/record';
import { mappingStateText } from './owned-media-review-copy';

type Overview = Awaited<ReturnType<OwnedMediaService['overview']>>;

export function ReviewList({ result }: { result: Overview }) {
  const time = viewerTime();
  if (!result.ok) {
    return <StateBlock kind={result.failure === 'NOT_PERMITTED' ? 'denied' : 'error'} title="Website reviews are unavailable." body={result.failure === 'NOT_PERMITTED' ? 'Reading reviews needs the Integrations view permission.' : 'Loop could not read the review state. This is a failure to read, not an empty list.'} />;
  }
  const { properties, schemaReady } = result.value;
  return (
    <Panel
      title="Website reviews"
      lead="One AI review per registered property: SEO and AEO findings, recommendations, cited evidence with its time windows, and the gaps Loop could not measure. GA4 is used only as aggregate visit evidence inside a review."
    >
      {!schemaReady ? (
        <StateBlock kind="unavailable" title="Reviews are not migrated yet." body="The review tables arrive with migration 20261214230000_owned_media_reviews. Until the Deploy Prisma Migrations workflow applies it, properties are listed but no review, mapping or proposal can be stored." compact />
      ) : null}
      {properties.length === 0 ? (
        <StateBlock kind="empty" title="No website properties are registered to this organization." body="Properties are registered with the Register Web Property workflow." />
      ) : (
        <table className="loop-table" aria-label="Website properties">
          <thead>
            <tr><th>Property</th><th>Lifecycle</th><th>GA4 binding</th><th>Repository</th><th>Latest review</th><th /></tr>
          </thead>
          <tbody>
            {properties.map(({ property, repository, latest }) => (
              <tr key={property.id}>
                <td data-label="Property">
                  <span className="loop-table__strong">{property.label ?? property.primaryDomain}</span>
                  <br />
                  <span className="loop-table__muted">{property.primaryDomain}{property.key === 'consumersupporthelp' ? ' · pilot' : ''}</span>
                </td>
                <td data-label="Lifecycle">{property.lifecycle}</td>
                <td data-label="GA4 binding">{property.ga4PropertyId ? 'Bound' : <span className="loop-table__muted">Not bound</span>}</td>
                <td data-label="Repository">
                  {repository ? `${repository.owner}/${repository.name}` : <span className="loop-table__muted">—</span>}
                  <br />
                  <span className="loop-table__muted">{schemaReady ? mappingStateText(repository?.state) : 'Not migrated'}</span>
                </td>
                <td data-label="Latest review">{latest ? time.dateTime(latest.createdAt) : <span className="loop-table__muted">None yet</span>}</td>
                <td data-label="Open">
                  <a className="loop-btn" href={`/app/admin/owned-media/${encodeURIComponent(property.key)}`}>Open review</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
