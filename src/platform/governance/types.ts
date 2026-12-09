import type {
  ContributorLink,
  ContributorProfile,
  FundingLink,
  ModuleManifest,
} from '../../core/feature-contract';
import type {
  SourceCreditProfile,
  SourceCreditVerification,
} from '../../core/source-credit-contract';

export type AttributionStatus = 'verified' | 'incomplete';
export type GovernanceProfileKind = 'person' | 'team' | 'organization';
export type GovernanceProfileId = string;

export interface GovernanceProfile {
  id: GovernanceProfileId;
  displayName: string;
  kind: GovernanceProfileKind;
  verification: AttributionStatus;
  email?: string;
  website?: string;
  git?: string;
  github?: string;
  links?: readonly ContributorLink[];
  funding?: readonly FundingLink[];
  aliases?: readonly string[];
}

export type FeatureCreditSource =
  | 'declared-credit'
  | 'manifest-author'
  | 'manifest-contributor'
  | 'manifest-inspiration'
  | 'owner-migration'
  | 'inherited-lineage';

export interface FeatureProfileRelationship {
  profileId?: GovernanceProfileId;
  profile?: GovernanceProfile;
  displayName: string;
  attributionStatus: AttributionStatus;
  originFeatureId: string;
  source: FeatureCreditSource;
  evidence?: string;
  declaredRole?: string;
}

export type ImplementationContribution =
  | 'original-implementation'
  | 'major-rewrite'
  | 'port'
  | 'unknown';

export interface FeatureImplementationAuthorRelationship extends FeatureProfileRelationship {
  contribution: ImplementationContribution;
}

export type ContributorContribution =
  | 'code'
  | 'tests'
  | 'documentation'
  | 'design'
  | 'research'
  | 'other';

export interface FeatureContributorRelationship extends FeatureProfileRelationship {
  contribution: ContributorContribution;
}

export type MaintainerScope = 'primary' | 'backup' | 'team';

export interface FeatureMaintainerRelationship extends FeatureProfileRelationship {
  scope: MaintainerScope;
}

export interface FeatureInspirationRelationship {
  sourceId: string;
  sourceProfile?: SourceCreditProfile;
  sourceName?: string;
  creatorName?: string;
  sourceVerification: SourceCreditVerification;
  attributionStatus: AttributionStatus;
  originFeatureId: string;
  source: Extract<FeatureCreditSource, 'declared-credit' | 'manifest-inspiration' | 'inherited-lineage'>;
  evidence?: string;
}

export type CreditLineageRelationship = 'absorbed' | 'superseded' | 'derived-from';

export interface FeatureCreditLineageRelationship {
  sourceFeatureId: string;
  relationship: CreditLineageRelationship;
  attributionStatus: AttributionStatus;
  source: Extract<FeatureCreditSource, 'declared-credit' | 'owner-migration' | 'inherited-lineage'>;
  evidence?: string;
}

export type FeatureAttributionIssueCode =
  | 'collective-implementation-author'
  | 'collective-maintainer-only'
  | 'missing-implementation-author'
  | 'missing-maintainer'
  | 'unknown-profile'
  | 'unknown-inspiration-source'
  | 'unverified-inspiration-source'
  | 'missing-lineage-feature';

export interface FeatureAttributionIssue {
  code: FeatureAttributionIssueCode;
  featureId: string;
  message: string;
  subjectId?: string;
}

export interface FeatureCreditRelationships {
  featureId: string;
  attributionStatus: AttributionStatus;
  implementationAuthors: readonly FeatureImplementationAuthorRelationship[];
  contributors: readonly FeatureContributorRelationship[];
  maintainers: readonly FeatureMaintainerRelationship[];
  inspirations: readonly FeatureInspirationRelationship[];
  creditLineage: readonly FeatureCreditLineageRelationship[];
  issues: readonly FeatureAttributionIssue[];
}

interface DeclaredProfileCredit {
  profileId: GovernanceProfileId;
  attributionStatus?: AttributionStatus;
  evidence?: string;
}

export interface DeclaredImplementationAuthorCredit extends DeclaredProfileCredit {
  contribution?: ImplementationContribution;
}

export interface DeclaredContributorCredit extends DeclaredProfileCredit {
  contribution?: ContributorContribution;
}

export interface DeclaredMaintainerCredit extends DeclaredProfileCredit {
  scope?: MaintainerScope;
}

export interface DeclaredInspirationCredit {
  sourceId: string;
  attributionStatus?: AttributionStatus;
  evidence?: string;
}

export interface DeclaredCreditLineage {
  sourceFeatureId: string;
  relationship?: CreditLineageRelationship;
  attributionStatus?: AttributionStatus;
  evidence?: string;
}

export interface FeatureCreditsDeclaration {
  implementationAuthors?: readonly DeclaredImplementationAuthorCredit[];
  contributors?: readonly DeclaredContributorCredit[];
  maintainers?: readonly DeclaredMaintainerCredit[];
  inspirations?: readonly DeclaredInspirationCredit[];
  creditLineage?: readonly DeclaredCreditLineage[];
}

export type GovernanceManifest = Pick<
  ModuleManifest,
  'id' | 'author' | 'contributors' | 'inspirations'
>;

export interface GovernanceFeatureInput {
  manifest: GovernanceManifest;
  credits?: FeatureCreditsDeclaration;
}

/** Structural boundary accepted from the composition catalogue without importing it. */
export interface GovernanceModuleDefinitionInput extends GovernanceFeatureInput {
  status: string;
  absorbedBy?: string;
}

export interface FeatureOwnerMigration {
  canonicalId: string;
  legacyIds: readonly string[];
}

export interface ModuleCatalogGovernanceInputs {
  features: readonly GovernanceFeatureInput[];
  ownerMigrations: readonly FeatureOwnerMigration[];
}

export interface FeatureCreditRegistryOptions {
  features: readonly GovernanceFeatureInput[];
  profiles?: readonly GovernanceProfile[];
  sourceProfiles?: readonly SourceCreditProfile[];
  ownerMigrations?: readonly FeatureOwnerMigration[];
}

export interface ManifestCreditResolutionOptions {
  credits?: FeatureCreditsDeclaration;
  profiles?: readonly GovernanceProfile[];
  sourceProfiles?: readonly SourceCreditProfile[];
}

export type LegacyContributorProfile = ContributorProfile;
