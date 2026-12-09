import type { FeatureEntry } from '../../platform/contracts';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { renderIntegrationLogReportingPanel } from './report-panel';
export { renderIntegrationLogReportingPanel, integrationReportCsv } from './report-panel';
export { renderIntegrationPayload } from './payload-panel';
export { extractMachineHtml, integrationIdFromUrl, isIntegrationRecordUrl, loadIntegrationReport, pageIndexes, parseLogTable } from './report-reader';
export type { IntegrationLogReport, IntegrationLogRow } from './report-reader';

const entry: FeatureEntry = {
  onAction(context) { openWorkbench({ initialFeatureId: 'integration-log-reporting', context }); },
  renderPanel: renderIntegrationLogReportingPanel,
};
export default entry;
