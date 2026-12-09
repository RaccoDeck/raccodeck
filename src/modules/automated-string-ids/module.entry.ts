import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { appendText as appendCoreText } from '../../core/ui-kit/content';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import {
  runRecordWriteOperation,
  type FieldHelpWriteOperation,
} from '../../core/page-bridge/page-write-runner';
import type { BridgeResult } from '../../core/page-bridge/page-bridge';
import { registerAutomatedStringIdLease, automatedStringIdPayloadHash, stringIdControl, stringIdRoleSignature, type AutomatedStringIdOperation, type AutomatedStringIdResult, type AutomatedStringIdOwner } from '../../core/write/automated-string-id-lease';
import { sha256Hex16, sha256JsonAuditHash as sha256AuditHash } from '../../core/security/hash';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import {
  beginHighRiskAction,
  completeHighRiskAction,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditFinalStatusV2,
} from '../../core/storage/write-power-mode';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';
import { findAutomatedStringIdFields, generateAutomatedStringId, inferAutomatedStringIdDefinitionKind, resolveAutomatedStringIdPrefix, shouldApplyAutomatedStringId } from './id-generation';
import { AUTOMATED_STRING_IDS_PREFIX_SETTING_KEY } from './module.manifest';

export function automatedStringIdValueHash(fieldId: string, value: string): string {
  return sha256Hex16(`${fieldId}\n${value}\n${value}`);
}

function auditStatus(result: BridgeResult<AutomatedStringIdResult>): HighRiskAuditFinalStatusV2 {
  if (result.ok) return 'success';
  if (/timed out|timeout/i.test(result.error ?? '')) return 'timeout';
  return 'error';
}

export function buildAutomatedStringIdHighRiskAuditInput(
  fieldId: string,
  beforeValue: string,
  proposedValue: string,
  pageUrl: string,
  status: HighRiskAuditFinalStatusV2,
  role?: string,
): CreateHighRiskAuditEntryV2Input {
  return {
    actionId: 'apply-proposed-id',
    featureId: 'automated-string-ids',
    operation: 'fieldHelpSetValue',
    pageUrl,
    result: status === 'success'
      ? 'Proposed Script ID applied.'
      : status === 'timeout'
        ? 'Proposed Script ID update timed out.'
        : 'Proposed Script ID could not be applied.',
    riskLevel: 'write',
    role,
    safeguards: {
      backup: { hash: 'not-applicable', state: 'not-created' },
      dryRun: false,
      payload: {
        hash: sha256AuditHash({ afterValue: proposedValue, beforeValue, fieldId }),
        marker: `field:${fieldId}`,
      },
    },
    status,
    target: fieldId,
    targetUrl: pageUrl,
  };
}

type AutomatedStringIdWriteOperation = Extract<FieldHelpWriteOperation, { kind: 'fieldHelpSetValue' }>;

interface AutomatedStringIdAuditDependencies {
  begin?: typeof beginHighRiskAction;
  complete?: typeof completeHighRiskAction;
  role?: string;
  run?: typeof runRecordWriteOperation;
  owner?: AutomatedStringIdOwner;
  nameId?: string;
  nameValue?: string;
}

export async function runAuditedAutomatedStringIdWrite(
  operation: AutomatedStringIdWriteOperation,
  pageUrl: string,
  dependencies: AutomatedStringIdAuditDependencies = {},
): Promise<BridgeResult<AutomatedStringIdResult>> {
  if (!dependencies.owner || !dependencies.nameId || !dependencies.nameValue) return { ok: false, error: 'A current reviewed Name and Script ID pair is required.' };
  const lease = registerAutomatedStringIdLease(dependencies.owner, dependencies.nameId, operation.fieldId, dependencies.nameValue, operation.beforeValue ?? '', pageUrl);
  if (!lease) return { ok: false, error: 'The reviewed String ID target is unavailable.' };
  const role = dependencies.role ?? (
    typeof document === 'undefined'
      ? undefined
      : buildFeatureExclusionContext(pageUrl, document).role
  );
  const preparedIntent = buildAutomatedStringIdHighRiskAuditInput(
    operation.fieldId,
    operation.beforeValue ?? '',
    operation.value,
    pageUrl,
    'error',
    role,
  );
  const { result: _result, status: _status, ...intentInput } = preparedIntent;
  let intent: Awaited<ReturnType<typeof beginHighRiskAction>>;
  try {
    intent = await (dependencies.begin ?? beginHighRiskAction)(intentInput);
  } catch {
    lease.revoke();
    return { ok: false, error: 'The proposed ID was not applied because its audit intent could not be stored.' };
  }

  let result: BridgeResult<AutomatedStringIdResult>;
  try {
    if (!lease.current()) throw new Error('The reviewed String ID proposal changed while recording its audit.');
    const request: AutomatedStringIdOperation = { kind: 'automatedStringIdApply', phase: 'execute', leaseId: lease.leaseId, issuedAt: lease.issuedAt, expiresAt: lease.expiresAt,
      intentId: intent.id, fieldId: operation.fieldId, nameId: dependencies.nameId, nameValue: dependencies.nameValue, beforeValue: operation.beforeValue ?? '', value: operation.value,
      valueHash: operation.valueHash, payloadHash: automatedStringIdPayloadHash(operation.fieldId, operation.beforeValue ?? '', operation.value), url: pageUrl, role: role ?? '', ownerHostId: lease.ownerHostId };
    result = await (dependencies.run ?? runRecordWriteOperation)(request, 6000) as BridgeResult<AutomatedStringIdResult>;
  } catch (error) {
    result = { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    lease.revoke();
  }
  const status = auditStatus(result);
  const finalInput = buildAutomatedStringIdHighRiskAuditInput(
    operation.fieldId,
    operation.beforeValue ?? '',
    operation.value,
    pageUrl,
    status,
    role,
  );
  try {
    await (dependencies.complete ?? completeHighRiskAction)(intent, {
      result: finalInput.result,
      safeguards: finalInput.safeguards,
      status,
    });
  } catch {
    if (result.ok) result = { ok: true, data: { ...result.data, auditPending: true } };
  }
  return result;
}

const appendText = appendCoreText;

export function renderAutomatedStringIdsPanel(
  container: HTMLElement,
  context: FeatureContext,
  helpers?: FeaturePanelHelpers,
): void {
  const visibleFields = resolveNetSuiteUiAdapter(document).collectFields();
  const fields = findAutomatedStringIdFields(visibleFields, context.url);
  const root = document.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  if (!fields.name || !fields.scriptId) {
    appendText(root, 'p', t('automatedStringIdsNoCompatibleFields', 'No unambiguous Name and Script ID fields were found on this form.'), 'muted');
    container.textContent = '';
    container.append(root);
    return;
  }

  const nameField = fields.name;
  const scriptIdField = fields.scriptId;
  const configuredPrefix = String(context.settings?.[AUTOMATED_STRING_IDS_PREFIX_SETTING_KEY] ?? '').trim();
  const prefix = resolveAutomatedStringIdPrefix(configuredPrefix, inferAutomatedStringIdDefinitionKind(visibleFields, context.url));
  const generated = generateAutomatedStringId(nameField.value, { prefix });
  const proposedId = generated.generated;
  if (!proposedId) {
    appendText(root, 'p', t('automatedStringIdsNoSourceValue', 'Enter a Name before generating an ID.'), 'muted');
    container.textContent = '';
    container.append(root);
    return;
  }

  const heading = appendText(root, 'strong', t('automatedStringIdsProposalTitle', 'Automated String ID proposal'));
  heading.id = 'nsp-automated-string-ids-title';
  const details = document.createElement('dl');
  for (const [label, value] of [
    [t('automatedStringIdsNameFieldLabel', 'Name field'), `${nameField.label} (${nameField.id})`],
    [t('automatedStringIdsTargetFieldLabel', 'Target field'), `${scriptIdField.label} (${scriptIdField.id})`],
    [t('automatedStringIdsProposedValueLabel', 'Proposed value'), proposedId],
  ]) {
    const term = document.createElement('dt');
    term.textContent = label;
    const definition = document.createElement('dd');
    definition.textContent = value;
    details.append(term, definition);
  }
  root.append(details);

  if (!shouldApplyAutomatedStringId(scriptIdField.value, proposedId)) {
    appendText(root, 'p', t('automatedStringIdsExistingValueNotice', 'The target field already contains a value. It will not be overwritten.'), 'warning');
    container.textContent = '';
    container.append(root);
    return;
  }

  appendText(root, 'p', t('automatedStringIdsNoAutoWriteNotice', 'Nothing is changed automatically. Applying updates only the current unsaved field; NetSuite Save remains your action.'), 'muted');

  const apply = document.createElement('button');
  apply.type = 'button';
  apply.textContent = t('automatedStringIdsApplyButton', 'Apply proposed ID');
  const controller = new AbortController();
  const abort = () => controller.abort();
  context.scope?.signal.addEventListener('abort', abort, { once: true });
  context.scope?.add(() => { context.scope?.signal.removeEventListener('abort', abort); controller.abort(); });
  const nativeRoot = document.documentElement;
  const sourceNode = stringIdControl(nameField.id), targetNode = stringIdControl(scriptIdField.id), roleSignature = stringIdRoleSignature();
  const current = () => !!sourceNode && !!targetNode && !controller.signal.aborted && !context.scope?.signal.aborted && root.isConnected && root.parentNode === container
    && root.ownerDocument === document && document.documentElement === nativeRoot && window.location.href === context.url
    && stringIdControl(nameField.id) === sourceNode && sourceNode?.value === nameField.value && stringIdControl(scriptIdField.id) === targetNode && stringIdRoleSignature() === roleSignature;
  let busy = false;
  apply.addEventListener('click', async () => {
    if (busy || !current()) return;
    busy = true; apply.disabled = true;
    helpers?.setBusy(true);
    const result = await runAuditedAutomatedStringIdWrite({
      beforeValue: scriptIdField.value,
      fieldId: scriptIdField.id,
      kind: 'fieldHelpSetValue',
      text: proposedId,
      url: context.url,
      value: proposedId,
      valueHash: automatedStringIdValueHash(scriptIdField.id, proposedId),
    }, context.url, { owner: { root, signal: controller.signal, isCurrent: current }, nameId: nameField.id, nameValue: nameField.value });
    busy = false;
    if (!current()) return;
    apply.disabled = result.ok;
    helpers?.setBusy(false);
    helpers?.setStatus(result.ok
      ? result.data.auditPending ? { tone: 'warning', text: t('automatedStringIdsAuditPending', 'The proposed ID was applied to the unsaved form; audit recording is pending.') }
        : { tone: 'success', text: t('automatedStringIdsApplySuccess', 'The proposed ID was applied to the unsaved form.') }
      : { tone: 'error', text: result.error ?? t('automatedStringIdsApplyFailure', 'The proposed ID could not be applied.') });
  });
  root.append(apply);
  container.textContent = '';
  container.append(root);
  apply.disabled = !current();
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'automated-string-ids', context });
  },
  renderPanel(container, context, helpers) {
    renderAutomatedStringIdsPanel(container, context, helpers);
  },
};

export default entry;
