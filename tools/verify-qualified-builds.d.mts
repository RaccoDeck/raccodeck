export interface QualifiedBuildTarget {
  readonly browser: 'chrome' | 'firefox';
  readonly directory: string;
  readonly profile: 'production' | 'internal-staging';
}

export function verifyBuildIdentity(
  identity: unknown,
  target: QualifiedBuildTarget,
  expectedSource: string,
  expectedVersion: string,
): string[];

export function verifyBuildIdentities(
  identities: Readonly<Record<string, unknown>>,
  expectedSource: string,
  expectedVersion: string,
): string[];
