import { scanCoreModuleBoundary } from './check-core-module-boundary';

const report = scanCoreModuleBoundary();
for (const dependency of report.unexpectedDependencies) {
  console.error(`Unexpected core-to-module dependency: ${dependency.importer}:${dependency.line} -> ${dependency.specifier}`);
}
for (const dependency of report.missingDeclaredDebt) {
  console.error(`Remove resolved dependency declaration: ${dependency.importer} -> ${dependency.specifier}`);
}
if (report.unexpectedDependencies.length || report.missingDeclaredDebt.length) process.exitCode = 1;
else console.log(`Core-to-module boundary passed: ${report.dependencies.length} declared dependencies, 0 unexpected.`);
