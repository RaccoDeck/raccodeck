export interface ShareableContentPolicy {
  schemaVersion: 1;
  rootFiles: string[];
  sourceDirectories: string[];
  documentationFiles: string[];
  documentationDirectories: string[];
  localOnlyPaths: string[];
}

export function validateShareablePolicy(value: unknown): ShareableContentPolicy;
export function unshareablePaths(paths: readonly string[], policy: unknown): string[];
export function checkShareableIndex(
  root?: string,
  options?: { policySource?: 'index' | 'working-tree' },
): { files: number };
