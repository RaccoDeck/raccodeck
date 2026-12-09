import {
  createScriptWorkspaceService,
  type ScriptWorkspaceAnalyzers,
} from '../platform/domains/services/script-workspace';

async function loadScriptWorkspaceAnalyzers(): Promise<ScriptWorkspaceAnalyzers> {
  const [analyzer, deploymentUrls, navigator, visibleSources] = await Promise.all([
    import('../modules/script-analyzer-lite/module.entry'),
    import('../modules/script-deployment-url-helper/module.entry'),
    import('../modules/suitescript-module-navigator/module.entry'),
    import('../modules/suitescript-visible-file-search/module.entry'),
  ]);
  return {
    analyzeSuiteScript: analyzer.analyzeSuiteScript,
    analyzeSuiteScriptModules: navigator.analyzeSuiteScriptModules,
    buildScriptDeploymentUrlReport: deploymentUrls.buildScriptDeploymentUrlReport,
    collectVisibleSuiteScriptSources: visibleSources.collectVisibleSuiteScriptSources,
  };
}

export const scriptWorkspaceService = createScriptWorkspaceService(
  loadScriptWorkspaceAnalyzers,
);

export const buildScriptWorkspaceContext =
  scriptWorkspaceService.buildScriptWorkspaceContext;
