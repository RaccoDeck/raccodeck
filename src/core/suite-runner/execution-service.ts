import {
  runRecordWriteOperation,
  type SuiteRunnerExecutionType,
  type SuiteRunnerOperation,
  type SuiteRunnerResult,
} from '../page-bridge/page-write-runner';
import { sha256Hex, sha256Hex16 } from '../security/hash';
import { buildFeatureExclusionContext } from '../storage/feature-exclusions';
import {
  beginHighRiskAction,
  completeHighRiskAction,
  type BeginHighRiskActionInput,
  type CompleteHighRiskActionInput,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditEntryV2,
  type HighRiskAuditFinalStatusV2,
  type HighRiskAuditStatusV2,
} from '../storage/write-power-mode';

export interface AuditedSuiteRunnerExecutionDependencies {
  beginAudit?: (input: BeginHighRiskActionInput) => Promise<HighRiskAuditEntryV2>;
  completeAudit?: (
    intent: HighRiskAuditEntryV2,
    outcome: CompleteHighRiskActionInput,
  ) => Promise<unknown>;
  runOperation?: typeof runRecordWriteOperation;
}

export interface AuditedSuiteRunnerExecutionOptions {
  contextUrl: string;
  featureId: string;
  operation: SuiteRunnerOperation;
  pageRoot?: ParentNode;
  signal?: AbortSignal;
  timeoutMs?: number;
  validateBeforeExecution?: () => boolean;
}

export type AuditedSuiteRunnerExecutionReason =
  | 'audit-intent-unavailable'
  | 'cancelled-before-execution'
  | 'execution-error'
  | 'invalid-result'
  | 'success'
  | 'timeout';

export interface AuditedSuiteRunnerExecutionOutcome {
  auditFinalized: boolean;
  error?: string;
  intentRecorded: boolean;
  ok: boolean;
  reason: AuditedSuiteRunnerExecutionReason;
  result?: SuiteRunnerResult;
  status: HighRiskAuditFinalStatusV2 | 'not-started';
}

export function hashSuiteRunnerSource(source: string): string {
  return sha256Hex16(source);
}

export function detectSuiteRunnerApis(source: string): string[] {
  const checks: Array<[string, RegExp]> = [
    ['N/record', /\bN\/record\b|record\.(load|submitFields|create|delete)/i],
    ['N/file', /\bN\/file\b|file\.(load|create|delete)/i],
    ['N/search', /\bN\/search\b|search\.create/i],
    ['N/query', /\bN\/query\b|query\.runSuiteQL/i],
    ['N/https', /\bN\/https\b|https\.(get|post|put|delete)/i],
    ['nlapi', /\bnlapi[A-Z]\w+/],
    ['fetch', /\bfetch\s*\(/],
  ];
  return checks.filter(([, pattern]) => pattern.test(source)).map(([api]) => api);
}

export function detectSuiteRunnerMutationApis(source: string): string[] {
  const checks: Array<[string, RegExp]> = [
    ['N/record mutation', /\brecord\.(submitFields|create|delete)\b|\.save\s*\(/i],
    ['N/file mutation', /\bfile\.(create|delete)\b/i],
    ['SuiteScript 1.0 mutation', /\bnlapi(Submit|Delete|Create)\w*/],
    ['HTTP mutation', /\bhttps\.(post|put|delete)\b|fetch\s*\(/i],
  ];
  return checks.filter(([, pattern]) => pattern.test(source)).map(([api]) => api);
}

export function buildSuiteRunnerOperation(
  executionType: SuiteRunnerExecutionType,
  source: string,
  url = location.href,
): SuiteRunnerOperation {
  return {
    codeHash: hashSuiteRunnerSource(`${executionType}\n${source}`),
    executionType,
    kind: 'suiteRunner',
    source,
    url,
  };
}

export function highRiskOperationForExecution(
  executionType: SuiteRunnerExecutionType,
): CreateHighRiskAuditEntryV2Input['operation'] {
  if (executionType === 'suiteql') return 'suiteqlExecute';
  if (executionType === 'suitescript1') return 'suitescript1Execute';
  return 'suitescript2Execute';
}

export function buildSuiteRunnerAuditEntryForFeature(
  featureId: string,
  operation: SuiteRunnerOperation,
  status: HighRiskAuditStatusV2,
  contextUrl: string,
  result?: SuiteRunnerResult,
  error?: string,
  pageRoot: ParentNode = document,
): CreateHighRiskAuditEntryV2Input {
  const visibleContext = buildFeatureExclusionContext(contextUrl, pageRoot);
  const auditPageUrl = (() => {
    const parsed = new URL(contextUrl);
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  })();
  // Recompute this bounded allow-list locally; never persist page-returned labels.
  const detectedApis = detectSuiteRunnerApis(operation.source);
  const resultSummary = error
    ? `SuiteRunner failed; errorHash=sha256:${sha256Hex(error)}; APIs=${detectedApis.join(',') || 'none'}`
    : `SuiteRunner completed; APIs=${detectedApis.join(',') || 'none'}; elapsedMs=${result?.elapsedMs ?? 'unknown'}; mutationDetected=${result?.mutationDetected ?? 'unknown'}`;
  return {
    actionId: `${operation.executionType}.execute`,
    featureId,
    operation: highRiskOperationForExecution(operation.executionType),
    pageUrl: auditPageUrl,
    result: resultSummary,
    riskLevel: 'debug',
    role: visibleContext.role,
    safeguards: {
      backup: operation.executionType === 'suiteql'
        ? { hash: 'not-applicable', state: 'not-applicable' }
        : { hash: 'not-applicable', state: 'not-created' },
      dryRun: false,
      payload: {
        hash: `sha256:${sha256Hex(`${operation.executionType}\n${operation.source}`)}`,
        marker: `suite-runner:${operation.executionType}:${operation.codeHash}`,
      },
    },
    status,
    target: `${operation.executionType}:${operation.codeHash}`,
    targetUrl: auditPageUrl,
  };
}

export function isMatchingSuiteRunnerResult(
  value: unknown,
  operation: SuiteRunnerOperation,
): value is SuiteRunnerResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as Partial<SuiteRunnerResult> & Record<string, unknown>;
  const requiredKeys = operation.executionType === 'suiteql'
    ? ['codeHash', 'columns', 'detectedApis', 'elapsedMs', 'executionType', 'kind', 'mutationDetected', 'resultPreview', 'rows']
    : ['codeHash', 'detectedApis', 'elapsedMs', 'executionType', 'kind', 'mutationDetected', 'resultPreview', 'value'];
  if (
    Object.keys(result).length !== requiredKeys.length ||
    requiredKeys.some((key) => !Object.prototype.hasOwnProperty.call(result, key))
  ) return false;
  const expectedApis = detectSuiteRunnerApis(operation.source);
  if (operation.executionType === 'suiteql' && !expectedApis.includes('N/query')) expectedApis.push('N/query');
  if (
    result.kind !== 'suiteRunner' ||
    result.executionType !== operation.executionType ||
    result.codeHash !== operation.codeHash
  ) return false;
  if (
    !Number.isInteger(result.elapsedMs) ||
    Number(result.elapsedMs) < 0 ||
    Number(result.elapsedMs) > 60_000 ||
    typeof result.mutationDetected !== 'boolean' ||
    result.mutationDetected !== (detectSuiteRunnerMutationApis(operation.source).length > 0) ||
    typeof result.resultPreview !== 'string' ||
    result.resultPreview.length > 4_003 ||
    !Array.isArray(result.detectedApis) ||
    result.detectedApis.length !== expectedApis.length ||
    result.detectedApis.some((api, index) => api !== expectedApis[index])
  ) return false;

  const isBoundedValue = (candidate: unknown, depth = 0, seen = new WeakSet<object>()): boolean => {
    if (depth > 10) return false;
    if (candidate === null || candidate === undefined || typeof candidate === 'boolean') return true;
    if (typeof candidate === 'string') return candidate.length <= 10_000;
    if (typeof candidate === 'number') return Number.isFinite(candidate);
    if (typeof candidate !== 'object' || seen.has(candidate)) return false;
    seen.add(candidate);
    if (Array.isArray(candidate)) {
      return candidate.length <= 5_000 && candidate.every((item) => isBoundedValue(item, depth + 1, seen));
    }
    const entries = Object.entries(candidate as Record<string, unknown>);
    return entries.length <= 100 && entries.every(([key, item]) =>
      key.length <= 256 && isBoundedValue(item, depth + 1, seen),
    );
  };

  if (operation.executionType !== 'suiteql') return isBoundedValue(result.value);
  if (
    !Array.isArray(result.columns) ||
    result.columns.length > 256 ||
    result.columns.some((column) => typeof column !== 'string' || !column || column.length > 256) ||
    new Set(result.columns).size !== result.columns.length ||
    !Array.isArray(result.rows) ||
    result.rows.length > 5_000
  ) return false;
  const columns = new Set(result.columns);
  return result.rows.every((row) =>
    Boolean(row) &&
    typeof row === 'object' &&
    !Array.isArray(row) &&
    Object.keys(row).every((key) => columns.has(key)) &&
    isBoundedValue(row),
  );
}

function classifyExecutionFailure(error: string): HighRiskAuditFinalStatusV2 {
  return /timed out|timeout/i.test(error) ? 'timeout' : 'error';
}

async function tryCompleteAudit(
  completeAudit: NonNullable<AuditedSuiteRunnerExecutionDependencies['completeAudit']>,
  intent: HighRiskAuditEntryV2,
  outcome: CompleteHighRiskActionInput,
): Promise<boolean> {
  try {
    await completeAudit(intent, outcome);
    return true;
  } catch {
    return false;
  }
}

export async function executeAuditedSuiteRunnerOperation(
  options: AuditedSuiteRunnerExecutionOptions,
  dependencies: AuditedSuiteRunnerExecutionDependencies = {},
): Promise<AuditedSuiteRunnerExecutionOutcome> {
  const beginAudit = dependencies.beginAudit ?? beginHighRiskAction;
  const completeAudit = dependencies.completeAudit ?? completeHighRiskAction;
  const runOperation = dependencies.runOperation ?? runRecordWriteOperation;
  const pageRoot = options.pageRoot ?? document;
  const mayExecute = (): boolean =>
    !options.signal?.aborted && (options.validateBeforeExecution?.() ?? true);

  if (!mayExecute()) {
    return {
      auditFinalized: false,
      error: 'SuiteRunner execution was cancelled before launch.',
      intentRecorded: false,
      ok: false,
      reason: 'cancelled-before-execution',
      status: 'not-started',
    };
  }

  const intentEntry = buildSuiteRunnerAuditEntryForFeature(
    options.featureId,
    options.operation,
    'intent-recorded',
    options.contextUrl,
    undefined,
    undefined,
    pageRoot,
  );
  const { result: intentResult, status: _intentStatus, ...intentInput } = intentEntry;
  let intent: HighRiskAuditEntryV2;
  try {
    intent = await beginAudit({ ...intentInput, result: intentResult });
  } catch {
    return {
      auditFinalized: false,
      error: 'SuiteRunner was not started because its local audit intent could not be recorded.',
      intentRecorded: false,
      ok: false,
      reason: 'audit-intent-unavailable',
      status: 'not-started',
    };
  }

  if (!mayExecute()) {
    const auditFinalized = await tryCompleteAudit(completeAudit, intent, {
      result: 'SuiteRunner execution cancelled because its active editor or page target changed before launch.',
      status: 'cancelled',
    });
    return {
      auditFinalized,
      error: 'SuiteRunner execution was cancelled before launch.',
      intentRecorded: true,
      ok: false,
      reason: 'cancelled-before-execution',
      status: 'cancelled',
    };
  }

  let operationResult: Awaited<ReturnType<typeof runRecordWriteOperation>>;
  try {
    operationResult = await runOperation(options.operation, options.timeoutMs ?? 10_000);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = classifyExecutionFailure(message);
    const auditFinalized = await tryCompleteAudit(completeAudit, intent, {
      result: `SuiteRunner failed; errorHash=sha256:${sha256Hex(message)}`,
      status,
    });
    return {
      auditFinalized,
      error: message,
      intentRecorded: true,
      ok: false,
      reason: status === 'timeout' ? 'timeout' : 'execution-error',
      status,
    };
  }

  const runnerResult = operationResult.ok && isMatchingSuiteRunnerResult(operationResult.data, options.operation)
    ? operationResult.data
    : undefined;
  if (!operationResult.ok || !runnerResult) {
    const error = operationResult.ok ? 'Unexpected SuiteRunner result.' : operationResult.error;
    const status = classifyExecutionFailure(error);
    const finalEntry = buildSuiteRunnerAuditEntryForFeature(
      options.featureId,
      options.operation,
      status,
      options.contextUrl,
      undefined,
      error,
      pageRoot,
    );
    const auditFinalized = await tryCompleteAudit(completeAudit, intent, {
      result: finalEntry.result,
      safeguards: finalEntry.safeguards,
      status,
    });
    return {
      auditFinalized,
      error,
      intentRecorded: true,
      ok: false,
      reason: operationResult.ok ? 'invalid-result' : status === 'timeout' ? 'timeout' : 'execution-error',
      status,
    };
  }

  const finalEntry = buildSuiteRunnerAuditEntryForFeature(
    options.featureId,
    options.operation,
    'success',
    options.contextUrl,
    runnerResult,
    undefined,
    pageRoot,
  );
  const auditFinalized = await tryCompleteAudit(completeAudit, intent, {
    result: finalEntry.result,
    safeguards: finalEntry.safeguards,
    status: 'success',
  });
  return {
    auditFinalized,
    intentRecorded: true,
    ok: true,
    reason: 'success',
    result: runnerResult,
    status: 'success',
  };
}
