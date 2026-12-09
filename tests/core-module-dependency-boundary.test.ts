import { describe, expect, it } from 'vitest';
import {
  CORE_MODULE_SCHEMA_DEBT,
  scanCoreModuleBoundary,
} from '../tools/check-core-module-boundary';

describe('core to feature-module dependency boundary', () => {
  const report = scanCoreModuleBoundary();

  it('keeps feature implementations and lazy module loaders out of core', () => {
    expect(
      report.dependencies.filter((dependency) => dependency.moduleImplementation),
    ).toEqual([]);
    expect(
      report.dependencies.filter((dependency) => dependency.kind === 'dynamic-import'),
    ).toEqual([]);
  });

  it('rejects new core dependencies on feature directories', () => {
    expect(report.unexpectedDependencies).toEqual([]);
  });

  it('makes every remaining schema/config dependency explicit and removable', () => {
    expect(report.missingDeclaredDebt).toEqual([]);
    expect(report.dependencies).toHaveLength(CORE_MODULE_SCHEMA_DEBT.length);
  });
});
