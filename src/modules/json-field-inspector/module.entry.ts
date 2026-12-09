import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../platform/contracts';
import { openWorkbench } from '../../core/ui-kit/workbench';
import {
  collectJsonFieldCandidatesV2,
  renderJsonFieldInspectorPanelV2,
  type JsonFieldCandidateV2,
} from './module.runtime';

export {
  JSON_FIELD_CANDIDATE_LIMIT,
  JSON_FIELD_CAPTURE_LIMIT,
  JSON_FIELD_COPY_TIMEOUT_MS,
  JSON_FIELD_DEPTH_LIMIT,
  JSON_FIELD_ID_LIMIT,
  JSON_FIELD_LABEL_LIMIT,
  JSON_FIELD_NODE_LIMIT,
  JSON_FIELD_PRETTY_TEXT_LIMIT,
  JSON_FIELD_TEXT_LIMIT,
  JSON_FIELD_TOTAL_TEXT_LIMIT,
  collectJsonFieldInspection,
  qualifyJsonFieldInspectorTarget,
  serializeJsonFieldInspection,
  writeJsonFieldClipboardText,
} from './module.runtime';
export type {
  JsonFieldCandidateV2 as JsonFieldCandidate,
  JsonFieldInspectionReport,
  JsonFieldInspectionSnapshot,
  JsonFieldInspectorTargetQualification,
} from './module.runtime';

export function collectJsonFieldCandidates(
  root: ParentNode = document,
  expectedUrl = location.href,
  liveUrl = location.href,
): JsonFieldCandidateV2[] {
  return collectJsonFieldCandidatesV2(root, expectedUrl, liveUrl);
}

export function renderJsonFieldInspectorPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  renderJsonFieldInspectorPanelV2(container, context, helpers);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'json-field-inspector', context });
  },
  renderPanel(container, context, helpers) {
    renderJsonFieldInspectorPanel(container, context, helpers);
  },
};

export default entry;
