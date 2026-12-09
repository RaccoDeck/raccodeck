import type { FeatureContext } from './feature-contract';
import { LifecycleScope } from './lifecycle-scope';

/** Uses the orchestrator scope or replaces a module-owned direct lifecycle scope. */
export function resolveFeatureLifecycleScope(
  context: FeatureContext,
  directScope: LifecycleScope | undefined,
  setDirectScope: (scope: LifecycleScope) => void,
): LifecycleScope {
  if (context.scope) return context.scope;
  void directScope?.dispose();
  const scope = new LifecycleScope();
  setDirectScope(scope);
  return scope;
}

/** Async equivalent for entries that must fully dispose a previous direct scope first. */
export async function resolveFeatureLifecycleScopeAsync(
  context: FeatureContext,
  directScope: LifecycleScope | undefined,
  setDirectScope: (scope: LifecycleScope) => void,
): Promise<LifecycleScope> {
  if (context.scope) return context.scope;
  await directScope?.dispose();
  const scope = new LifecycleScope();
  setDirectScope(scope);
  return scope;
}

/** Runs and clears an optionally registered cleanup callback exactly once. */
export function runRegisteredCleanup(source: { cleanup?: () => void }): void {
  source.cleanup?.();
  source.cleanup = undefined;
}
