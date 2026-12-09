import React, { useMemo } from 'react';
import { moduleCreditRegistry } from '../../composition/module-credits';
import { moduleMetadata } from '../../composition/module-metadata.generated';
import type { FeatureAttributionIssue, FeatureCreditRelationships } from '../../platform/governance';
import { translate, translatePlural } from '../i18n';
import { RedwoodBadge } from './RedwoodPrimitives';

function resolveCredits(featureId: string): FeatureCreditRelationships | undefined {
  try {
    return moduleCreditRegistry.resolve(featureId);
  } catch {
    return undefined;
  }
}

function names(values: readonly { displayName: string }[]): string {
  return values.map((value) => value.displayName).join(', ');
}

function moduleStatusLabel(status: 'experimental' | 'stable' | 'deprecated' | 'absorbed'): string {
  const messageKeys = {
    experimental: 'moduleStatusExperimental',
    stable: 'moduleStatusStable',
    deprecated: 'moduleStatusDeprecated',
    absorbed: 'moduleStatusAbsorbed',
  } as const;
  return translate(messageKeys[status]);
}

function issueLabel(issue: FeatureAttributionIssue): string {
  switch (issue.code) {
    case 'missing-implementation-author': return translate('creditsIssueMissingAuthor');
    case 'missing-maintainer': return translate('creditsIssueMissingMaintainer');
    case 'collective-implementation-author': return translate('creditsIssueCollectiveAuthor');
    case 'collective-maintainer-only': return translate('creditsIssueCollectiveMaintainer');
    case 'unknown-profile': return translate('creditsIssueUnknownProfile');
    case 'unknown-inspiration-source': return translate('creditsIssueUnknownInspiration');
    case 'unverified-inspiration-source': return translate('creditsIssueUnverifiedInspiration');
    case 'missing-lineage-feature': return translate('creditsIssueMissingLineage');
  }
}

export function ModuleCreditDetails({ featureId }: { featureId: string }) {
  const credits = useMemo(() => resolveCredits(featureId), [featureId]);
  if (!credits) return null;
  const definition = moduleMetadata.find((candidate) => candidate.manifest.id === featureId);

  const statusTone = credits.attributionStatus === 'verified' ? 'success' : 'warning';
  return (
    <section className="nsp-governance-credits" data-testid={`options-governance-credits-${featureId}`}>
      <div className="nsp-governance-credits-heading">
        <div>
          <strong>{translate('creditsGovernanceTitle')}</strong>
          <span>{translate('creditsGovernanceDescription')}</span>
        </div>
        <div className="nsp-governance-badges">
          <RedwoodBadge tone={statusTone}>
            {credits.attributionStatus === 'verified'
              ? translate('creditsStatusVerified')
              : translate('creditsStatusIncomplete')}
          </RedwoodBadge>
          {definition ? <RedwoodBadge tone={definition.status === 'stable' ? 'success' : 'warning'}>
            {translate('moduleDefinitionStatus', { params: { status: moduleStatusLabel(definition.status) } })}
          </RedwoodBadge> : null}
        </div>
      </div>
      <p className="nsp-module-qualification-note">{translate('moduleQualificationDisclaimer')}</p>
      <dl className="nsp-governance-credit-grid">
        <div>
          <dt>{translate('creditsOriginalAuthors')}</dt>
          <dd>{credits.implementationAuthors.length
            ? names(credits.implementationAuthors)
            : translate('creditsNotRecorded')}</dd>
        </div>
        <div>
          <dt>{translate('creditsCurrentMaintainers')}</dt>
          <dd>{credits.maintainers.length
            ? names(credits.maintainers)
            : translate('creditsNeedsMaintainer')}</dd>
        </div>
        <div>
          <dt>{translate('creditsInspirations')}</dt>
          <dd>{credits.inspirations.length
            ? credits.inspirations.map((inspiration) => (
              inspiration.creatorName
                ? `${inspiration.sourceName ?? inspiration.sourceId} — ${inspiration.creatorName}`
                : inspiration.sourceName ?? inspiration.sourceId
            )).join(', ')
            : translate('creditsNoneDeclared')}</dd>
        </div>
        <div>
          <dt>{translate('creditsAbsorbedLineage')}</dt>
          <dd>{credits.creditLineage.length
            ? credits.creditLineage.map((lineage) => lineage.sourceFeatureId).join(', ')
            : translate('creditsNoAbsorbedLineage')}</dd>
        </div>
      </dl>
      {credits.issues.length ? (
        <details className="nsp-governance-issues">
          <summary>{translatePlural(
            { one: 'creditsIssueCountOne', other: 'creditsIssueCountOther' },
            credits.issues.length,
          )}</summary>
          <ul>
            {credits.issues.map((issue) => <li key={`${issue.code}:${issue.subjectId ?? ''}`}>{issueLabel(issue)}</li>)}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

export function ModuleCreditOverview() {
  const relationships = useMemo(
    () => moduleCreditRegistry.featureIds.map((featureId) => moduleCreditRegistry.resolve(featureId)),
    [],
  );
  const completeCount = relationships.filter((credits) => credits.attributionStatus === 'verified').length;
  const incomplete = relationships.filter((credits) => credits.attributionStatus === 'incomplete');

  return (
    <section className="nsp-governance-overview" data-testid="options-governance-overview">
      <div className="nsp-governance-overview-heading">
        <div>
          <h2>{translate('creditsGovernanceOverviewTitle')}</h2>
          <p>{translate('creditsGovernanceOverviewDescription')}</p>
        </div>
        <div className="nsp-governance-metrics">
          <span><strong>{completeCount}</strong>{translate('creditsVerifiedModules')}</span>
          <span><strong>{incomplete.length}</strong>{translate('creditsIncompleteModules')}</span>
        </div>
      </div>
      {incomplete.length ? (
        <details className="nsp-governance-incomplete-list">
          <summary>{translatePlural(
            { one: 'creditsIncompleteSummaryOne', other: 'creditsIncompleteSummaryOther' },
            incomplete.length,
          )}</summary>
          <ul>
            {incomplete.map((credits) => (
              <li key={credits.featureId}>
                <code>{credits.featureId}</code>
                <span>{translatePlural(
                  { one: 'creditsIssueCountOne', other: 'creditsIssueCountOther' },
                  credits.issues.length,
                )}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
