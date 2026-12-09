import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readPrivateUatTarget } from './private-uat-target.mjs';

const REPOSITORY_ROOT = existsSync(resolve(process.cwd(), 'package.json'))
  ? resolve(process.cwd())
  : resolve(fileURLToPath(new URL('../', import.meta.url)));

const OWNER_SPECS = Object.freeze({
  'in-search-preview': Object.freeze({
    domain: 'saved-search',
    legacyIds: Object.freeze(['saved-search-split-view']),
  }),
  'advanced-pdf-template-documenter': Object.freeze({
    domain: 'advanced-pdf',
    legacyIds: Object.freeze(['advanced-pdf-editor-enhancements']),
  }),
  'fixed-sublist-headers': Object.freeze({
    domain: 'form-sublist-ergonomics',
    legacyIds: Object.freeze([
      'coloured-field-groups',
      'fixed-sublist-column',
      'fixed-tabs',
      'smaller-dropdown-options',
      'smaller-navigation-options',
      'smaller-sublist-headers',
    ]),
  }),
  'workflow-field-finder': Object.freeze({
    domain: 'workflow',
    legacyIds: Object.freeze([
      'wf-coloured-transitions',
      'workflow',
      'workflow-searcher',
    ]),
  }),
});

const SCENARIO_SPECS = Object.freeze({
  'saved-search-owner-parity': Object.freeze({
    dependsOn: Object.freeze([]),
    domain: 'saved-search',
    legacyIds: Object.freeze(['saved-search-split-view']),
    ownerId: 'in-search-preview',
    runbookSha256: '0F77DD0B3BA2067E959D53BC758399A8C5739527B0AE9B1EC4F823A4EA3B929A',
    target: Object.freeze({
      confirmed: true,
      disposable: false,
      internalId: '79',
      kind: 'authenticated-demo-netsuite-saved-search-editor',
      pathname: '/app/common/search/search.nl',
      requiredSearchParams: Object.freeze({ cu: 'T', e: 'T' }),
      url: 'required',
    }),
  }),
  'advanced-pdf-preview-parity': Object.freeze({
    dependsOn: Object.freeze([]),
    domain: 'advanced-pdf',
    legacyIds: Object.freeze(['advanced-pdf-editor-enhancements']),
    ownerId: 'advanced-pdf-template-documenter',
    runbookSha256: '113395F70A65C3440F6F01C3F93F786BB9741700AAED2B4F5B5B4E13841F41B6',
    target: Object.freeze({
      confirmed: true,
      disposable: false,
      internalId: '49',
      kind: 'authenticated-demo-netsuite-advanced-pdf-editor-with-visible-source',
      pathname: '/app/common/custom/advancedprint/pdftemplate.nl',
      requiredSearchParams: Object.freeze({
        e: 'T',
        nl: 'T',
        pt: 'TRANSACTION',
        source: 'F',
        tt: 'VendBill',
      }),
      url: 'required',
    }),
  }),
  'advanced-pdf-disposable-write-parity': Object.freeze({
    dependsOn: Object.freeze(['advanced-pdf-preview-parity']),
    domain: 'advanced-pdf',
    legacyIds: Object.freeze(['advanced-pdf-editor-enhancements']),
    ownerId: 'advanced-pdf-template-documenter',
    runbookSha256: 'F5D41ABC9435BB6AD67EAC16B006E12E9B023F9743221898D2E8938281E0C2B4',
    target: Object.freeze({
      disposable: true,
      forbiddenInternalIds: Object.freeze(['49', '102', '104']),
      kind: 'authenticated-demo-netsuite-advanced-pdf-unsaved-make-copy-draft',
      pathname: '/app/common/custom/advancedprint/pdftemplate.nl',
      qualified: Object.freeze({
        get account() { return readPrivateUatTarget(REPOSITORY_ROOT).account; },
      }),
      requiredSearchParams: Object.freeze({ e: 'T' }),
      scoped: true,
      url: 'nullable-until-first-save',
    }),
  }),
  'form-sublist-layout-parity': Object.freeze({
    dependsOn: Object.freeze([]),
    domain: 'form-sublist-ergonomics',
    legacyIds: Object.freeze([
      'coloured-field-groups',
      'fixed-sublist-column',
      'fixed-tabs',
      'smaller-sublist-headers',
    ]),
    ownerId: 'fixed-sublist-headers',
    runbookSha256: '92FD8FC18270FB07D2C87995C63DA53F1986F473966DB4107739D1BA5989FE71',
    target: Object.freeze({
      confirmed: true,
      disposable: false,
      internalId: '6606',
      kind: 'authenticated-demo-netsuite-record-with-form-tabs-and-populated-sublist',
      pathname: '/app/accounting/transactions/salesord.nl',
      requiredSearchParams: Object.freeze({ e: 'T' }),
      url: 'required',
    }),
  }),
  'form-sublist-menu-ergonomics-parity': Object.freeze({
    dependsOn: Object.freeze(['form-sublist-layout-parity']),
    domain: 'form-sublist-ergonomics',
    legacyIds: Object.freeze([
      'smaller-dropdown-options',
      'smaller-navigation-options',
    ]),
    ownerId: 'fixed-sublist-headers',
    runbookSha256: '65D720DE2378017F35650A30256372616C928898D0C9C634C98FA9DB5A7678F9',
    target: Object.freeze({
      confirmed: true,
      disposable: false,
      internalId: '6606',
      kind: 'authenticated-demo-netsuite-page-with-native-navigation-and-long-dropdown',
      pathname: '/app/accounting/transactions/salesord.nl',
      requiredSearchParams: Object.freeze({ e: 'T' }),
      url: 'required',
    }),
  }),
  'workflow-explorer-parity': Object.freeze({
    dependsOn: Object.freeze([]),
    domain: 'workflow',
    legacyIds: Object.freeze([
      'wf-coloured-transitions',
      'workflow',
      'workflow-searcher',
    ]),
    ownerId: 'workflow-field-finder',
    runbookSha256: 'D17B23CF0471010E0977A977FFF879699D27D581C8CF7166CC542D26AEA9BAFD',
    target: Object.freeze({
      confirmed: true,
      disposable: false,
      internalId: '1',
      kind: 'authenticated-demo-netsuite-redwood-workflow-canvas-with-real-state-and-transition-data',
      pathname: '/app/common/workflow/setup/workflowmanager.nl',
      qualified: Object.freeze({
        get account() { return readPrivateUatTarget(REPOSITORY_ROOT).account; },
        internalId: '1',
        mutationPerformed: false,
        name: '3 Way Match Vendor Bill Approval',
        resolvedReference: '/app/common/workflow/setup/nextgen/workflowdesktop.nl',
        rightSummaryConfirmed: true,
        role: 'Administrator',
        svgTransitionPathsConfirmed: true,
        visibleStateCountMinimum: 9,
        visibleWorkflowCount: 19,
      }),
      scoped: true,
      url: 'required',
    }),
  }),
});

const PROOF_CONTRACTS = Object.freeze({
  'saved-search-owner-parity': Object.freeze({
    exactCounts: Object.freeze({
      canonicalOwnerCount: 1,
      cspViolationCount: 0,
      dialogCount: 0,
      consoleErrorCount: 0,
      legacyControlCount: 0,
      ownedIframeCount: 1,
      postCleanupCanonicalOwnerCount: 0,
      postCleanupLegacyControlCount: 0,
      postCleanupOwnedIframeCount: 0,
      reconciliationCycles: 10,
    }),
    trueFlags: Object.freeze([
      'bodyPaddingUnchangedVerified',
      'cleanupVerified',
      'dividerDownVerified',
      'dividerUpVerified',
      'formValuesUnchangedVerified',
      'menuStackingVerified',
      'previewRenderedVerified',
      'scrollStateRestoredAfterCleanupVerified',
      'urlUnchangedVerified',
    ]),
  }),
  'advanced-pdf-preview-parity': Object.freeze({
    exactCounts: Object.freeze({
      canonicalToolbarCount: 1,
      consoleErrorCount: 0,
      cspViolationCount: 0,
      legacyControlCount: 0,
      ownedIframeCount: 1,
      prePreviewNativePreviewSubmissionCount: 0,
      prePreviewOwnedIframeCount: 0,
      prePreviewPlaceholderCount: 1,
      postCleanupAutocompleteSurfaceCount: 0,
      postCleanupOwnedIframeCount: 0,
      postCleanupSidePreviewCount: 0,
      postCleanupTimerCount: 0,
      postCleanupToolbarCount: 0,
      reconciliationCycles: 10,
      sandboxWarningCount: 0,
      sidePreviewCount: 1,
    }),
    exactTextValues: Object.freeze({
      unsafeUrlGuardReference: 'tests/advanced-pdf-power-tools.test.ts#rejects-an-uncorrelated-native-preview-form-action',
    }),
    requiredTextFields: Object.freeze([
      'sourceAfterUndoSha256',
      'sourceBeforeSha256',
    ]),
    trueFlags: Object.freeze([
      'autocompleteVerified',
      'adaptiveNativeEditorViewportFillVerified',
      'cleanupVerified',
      'failureRenderedAsTextVerified',
      'livePreviewVerified',
      'lateTinyMceCanvasResizeVerified',
      'previewDeferredUntilExplicitActionVerified',
      'previewDelegationVerified',
      'resizingVerified',
      'shortcutsVerified',
      'sourceUnchangedVerified',
      'unsafeUrlRejectedVerified',
      'versionsVerified',
      'zIndexVerified',
    ]),
  }),
  'advanced-pdf-disposable-write-parity': Object.freeze({
    distinctTextFields: Object.freeze([
      Object.freeze(['nativeSaveControlIdentity', 'nativeSaveAndEditControlIdentity']),
    ]),
    exactCounts: Object.freeze({
      autocompleteInsertionCount: 1,
      firstPersistenceSaveDelegations: 1,
      makeCopyDelegations: 1,
      nativeSaveAndEditDelegations: 1,
      postCleanupOwnedIframeCount: 0,
      postCleanupOwnedSurfaceCount: 0,
      postCleanupPendingWriteCount: 0,
    }),
    exactTextArrays: Object.freeze({
      auditTypedFields: Object.freeze(['operation', 'outcome', 'target']),
    }),
    requiredTextFields: Object.freeze([
      'baselineSha256',
      'capabilityPath',
      'cleanupBranch',
      'draftCreatedFromInternalId',
      'draftInternalIdBeforeFirstSave',
      'draftUrlBeforeFirstSave',
      'finalState',
      'firstSaveCreatedInternalId',
      'marker',
      'markerCreatedAt',
      'nativeSaveAndEditControlIdentity',
      'nativeSaveControlIdentity',
    ]),
    trueFlags: Object.freeze([
      'auditVerified',
      'autocompleteChangeEventVerified',
      'autocompleteUndoVerified',
      'autocompleteVerified',
      'baselineCapturedBeforeMarkerVerified',
      'cleanupVerified',
      'createdThisRunVerified',
      'firstSaveCreatedInternalIdVerified',
      'makeCopyDraftUnpersistedVerified',
      'markerAbsentAfterCleanupVerified',
      'markerInNameVerified',
      'markerInSourceVerified',
      'markerPlacedBeforeFirstSaveVerified',
      'noOperationConfirmationVerified',
      'persistenceVerified',
      'seedUnchangedVerified',
      'singleInsertionVerified',
      'targetSchemaMarkerValidated',
    ]),
    structuredActions: Object.freeze([
      'makeCopy',
      'firstSave',
      'saveAndEdit',
      'cleanup',
    ]),
    structuredActionFields: Object.freeze([
      'controlIdentity',
      'expectedClicks',
      'observedClicks',
      'correlationId',
      'occurredAt',
      'terminalStatus',
    ]),
  }),
  'form-sublist-layout-parity': Object.freeze({
    exactCounts: Object.freeze({
      legacyControlCount: 0,
      postCleanupListenerCount: 0,
      postCleanupObserverCount: 0,
      postCleanupOwnedAttributeCount: 0,
      postCleanupOwnedStyleCount: 0,
      postCleanupTimerCount: 0,
      reconciliationCycles: 10,
    }),
    exactTextArrays: Object.freeze({
      capabilitiesVerified: Object.freeze([
        'coloured-field-groups',
        'compact-density',
        'fixed-sublist-column',
        'fixed-tabs',
        'smaller-sublist-headers',
        'sticky-sublist-headers',
        'sublist-height',
        'nowrap-headers',
      ]),
    }),
    trueFlags: Object.freeze([
      'cleanupVerified',
      'horizontalScrollVerified',
      'menuStackingVerified',
      'recordValueUnchangedVerified',
      'singletonVerified',
      'verticalScrollVerified',
    ]),
  }),
  'form-sublist-menu-ergonomics-parity': Object.freeze({
    exactCounts: Object.freeze({
      legacyControlCount: 0,
      postCleanupListenerCount: 0,
      postCleanupOwnedAttributeCount: 0,
      postCleanupOwnedStyleCount: 0,
      reconciliationCycles: 10,
    }),
    integerRanges: Object.freeze({
      dropdownPixelHeight: Object.freeze({ default: 0, maximum: 40, minimum: 0 }),
      navigationPixelHeight: Object.freeze({ default: 30, maximum: 80, minimum: 18 }),
    }),
    trueFlags: Object.freeze([
      'cleanupVerified',
      'keyboardVerified',
      'menuStackingVerified',
      'recordValueUnchangedVerified',
      'selectionUnchangedVerified',
      'singletonVerified',
    ]),
  }),
  'workflow-explorer-parity': Object.freeze({
    exactCounts: Object.freeze({
      canonicalButtonCount: 1,
      canonicalModalCount: 1,
      legacyControlCount: 0,
      ownerCacheEntryCount: 1,
      postCleanupCanonicalButtonCount: 0,
      postCleanupCanonicalModalCount: 0,
      postCleanupColoredPathCount: 0,
      postCleanupOwnerCacheEntryCount: 0,
      postCleanupProgressSurfaceCount: 0,
      reconciliationCycles: 10,
    }),
    positiveIntegerFields: Object.freeze([
      'progressUpdateCount',
      'visibleActionCount',
      'visibleStateCount',
      'visibleTransitionCount',
      'visibleWorkflowCount',
    ]),
    requiredTextFields: Object.freeze(['cacheWorkflowInternalId']),
    trueFlags: Object.freeze([
      'cacheCorrelationVerified',
      'cacheRefreshVerified',
      'cleanupVerified',
      'menuStackingVerified',
      'progressVerified',
      'readOnlyVerified',
      'singletonVerified',
      'staleNavigationAbortVerified',
      'transitionColoringVerified',
    ]),
  }),
});

const ADVANCED_PDF_WRITE_SEQUENCE = Object.freeze([
  'open-unsaved-make-copy-draft',
  'capture-baseline-before-marker',
  'apply-marker-before-first-save',
  'native-save-creates-disposable-internal-id',
  'verify-persistence-after-reload',
  'native-save-and-edit-once',
  'cleanup-and-verify',
]);

const VISUAL_REVIEW_CONTRACT = Object.freeze({
  allowedStatuses: Object.freeze(['captured', 'blocked']),
  blockedRequires: Object.freeze(['blocker', 'observations']),
  capturedRequires: Object.freeze(['screenshotReference', 'screenshotSha256', 'observations']),
  validatedRequiresStatus: 'captured',
});

const P1_ARTIFACT_CAMPAIGN = Object.freeze({
  id: 'p1-42f94c3-20260810',
  startedAt: '2026-08-10T04:15:10.303Z',
});

const ALLOWED_STATUSES = new Set([
  'blocked-target',
  'pending-current-artifact',
  'validated-on-corrective-build',
  'validated-current-artifact',
]);

function isValidatedStatus(status) {
  return status === 'validated-current-artifact'
    || status === 'validated-on-corrective-build';
}

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value;
}

function assertText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

function assertSha256(value, label) {
  const hash = assertText(value, label).toUpperCase();
  if (!/^[A-F0-9]{64}$/.test(hash)) {
    throw new Error(`${label} must be a 64-character SHA-256 value.`);
  }
  return hash;
}

function assertIsoTimestamp(value, label) {
  const timestamp = assertText(value, label);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/.test(timestamp)
    || !Number.isFinite(Date.parse(timestamp))) {
    throw new Error(`${label} must be an ISO-8601 timestamp with a timezone.`);
  }
  return Object.freeze({ milliseconds: Date.parse(timestamp), timestamp });
}

function assertTextArray(value, label) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${label} must be a non-empty array.`);
  }
  return value.map((entry, index) => assertText(entry, `${label}[${index}]`));
}

function assertTextArrayAllowEmpty(value, label) {
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be an array.`);
  }
  return value.map((entry, index) => assertText(entry, `${label}[${index}]`));
}

function assertExactArray(actual, expected, label) {
  if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
    throw new Error(`${label} must be exactly: ${expected.join(', ')}.`);
  }
}

function parseNetSuiteTargetUrl(value, label, options = {}) {
  const confirmedOrigin = readPrivateUatTarget(REPOSITORY_ROOT).origin;
  const url = assertText(value, label);
  let parsed;
  try {
    parsed = new URL(url, confirmedOrigin);
  } catch {
    throw new Error(`${label} must be an absolute HTTPS NetSuite URL or an /app/ path.`);
  }
  if (parsed.protocol !== 'https:' || !/(?:^|\.)netsuite\.com$/i.test(parsed.hostname)) {
    throw new Error(`${label} must be an absolute HTTPS NetSuite URL or an /app/ path.`);
  }
  if (parsed.username || parsed.password || parsed.port) {
    throw new Error(`${label} must not contain credentials or a custom port.`);
  }
  if (options.absolute === true
    && (!/^https:\/\//i.test(url) || parsed.origin !== confirmedOrigin)) {
    throw new Error(`${label} must be an absolute URL for the approved private UAT target.`);
  }
  return parsed;
}

function assertExpectedTargetRoute(parsed, expected, label, target) {
  if (expected.pathname && parsed.pathname !== expected.pathname) {
    throw new Error(`${label} must use ${expected.pathname}.`);
  }
  const internalIds = parsed.searchParams.getAll('id');
  const actualInternalId = internalIds.length === 1 ? internalIds[0] : null;
  if (expected.internalId && actualInternalId !== expected.internalId) {
    throw new Error(`${label} must use internal ID ${expected.internalId}.`);
  }
  for (const [field, expectedValue] of Object.entries(expected.requiredSearchParams ?? {})) {
    const values = parsed.searchParams.getAll(field);
    if (values.length !== 1 || values[0] !== expectedValue) {
      throw new Error(`${label} must use ${field}=${expectedValue}.`);
    }
  }
  if (expected.forbiddenInternalIds) {
    const targetInternalId = String(target.internalId ?? '');
    if (!/^[1-9]\d*$/.test(targetInternalId)
      || expected.forbiddenInternalIds.includes(targetInternalId)
      || actualInternalId !== targetInternalId) {
      throw new Error(`${label} must match the new disposable internal ID and must never use seed 49 or existing IDs 102/104.`);
    }
  }
}

function assertScenarioTarget(scenario, label, expected) {
  const target = assertObject(scenario.target, `${label}.target`);
  if (target.kind !== expected.kind) {
    throw new Error(`${label}.target.kind must be ${expected.kind}.`);
  }
  if (typeof target.confirmed !== 'boolean' || typeof target.disposable !== 'boolean') {
    throw new Error(`${label}.target confirmed and disposable must be booleans.`);
  }
  if (target.disposable !== expected.disposable) {
    throw new Error(`${label}.target.disposable must be ${String(expected.disposable)}.`);
  }
  if (expected.confirmed === true
    && scenario.status !== 'blocked-target'
    && target.confirmed !== true) {
    throw new Error(`${label}.target.confirmed must be ${String(expected.confirmed)}.`);
  }
  const reference = assertText(target.reference, `${label}.target.reference`);
  if (expected.pathname && !expected.forbiddenInternalIds) {
    const parsedReference = parseNetSuiteTargetUrl(reference, `${label}.target.reference`);
    assertExpectedTargetRoute(parsedReference, expected, `${label}.target.reference`, target);
  }
  if (!Object.hasOwn(target, 'url')) {
    throw new Error(`${label}.target.url must be explicit.`);
  }
  if (!target.confirmed) {
    if (target.url !== null) {
      throw new Error(`${label}.target.url must remain null until the target is confirmed.`);
    }
  } else {
    const parsedUrl = parseNetSuiteTargetUrl(
      target.url,
      `${label}.target.url`,
      { absolute: true },
    );
    assertExpectedTargetRoute(parsedUrl, expected, `${label}.target.url`, target);
  }
  if (expected.scoped) {
    assertText(target.account, `${label}.target.account`);
    assertText(target.role, `${label}.target.role`);
  }
  if (expected.qualified) {
    for (const [field, expectedValue] of Object.entries(expected.qualified)) {
      if (target[field] !== expectedValue) {
        if (field === 'account') throw new Error(`${label}.target.account must match the approved private target.`);
        throw new Error(`${label}.target.${field} must remain ${String(expectedValue)}.`);
      }
    }
  }
  if (scenario.status === 'blocked-target') {
    assertText(target.blocker, `${label}.target.blocker`);
    if (target.confirmed) {
      throw new Error(`${label} cannot be blocked with a confirmed target.`);
    }
  }
  if (isValidatedStatus(scenario.status) && !target.confirmed) {
    throw new Error(`${label} cannot be validated without a confirmed target.`);
  }
  return target;
}

function assertProofContract(scenario, label) {
  const expected = PROOF_CONTRACTS[scenario.id];
  const actual = assertObject(scenario.proofContract, `${label}.proofContract`);
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(`${label}.proofContract does not match the executable P1 proof contract.`);
  }
  return expected;
}

function assertProofContractFields(proof, contract, label) {
  for (const [field, expected] of Object.entries(contract.exactCounts ?? {})) {
    if (proof[field] !== expected) {
      throw new Error(`${label}.${field} must be exactly ${expected}.`);
    }
  }
  for (const field of contract.trueFlags ?? []) {
    if (proof[field] !== true) {
      throw new Error(`${label}.${field} must be true.`);
    }
  }
  for (const field of contract.positiveIntegerFields ?? []) {
    if (!Number.isInteger(proof[field]) || proof[field] < 1) {
      throw new Error(`${label}.${field} must be a positive integer.`);
    }
  }
  for (const field of contract.requiredTextFields ?? []) {
    assertText(proof[field], `${label}.${field}`);
  }
  for (const [field, expected] of Object.entries(contract.exactTextArrays ?? {})) {
    const actual = assertTextArray(proof[field], `${label}.${field}`).sort();
    assertExactArray(actual, [...expected].sort(), `${label}.${field}`);
  }
  for (const [field, expected] of Object.entries(contract.exactTextValues ?? {})) {
    if (proof[field] !== expected) {
      throw new Error(`${label}.${field} must be exactly ${expected}.`);
    }
  }
  for (const [field, range] of Object.entries(contract.integerRanges ?? {})) {
    const value = proof[field];
    if (!Number.isInteger(value) || value < range.minimum || value > range.maximum) {
      throw new Error(
        `${label}.${field} must be an integer from ${range.minimum} through ${range.maximum}.`,
      );
    }
    if (value === range.default) {
      throw new Error(`${label}.${field} must exercise a non-default value.`);
    }
  }
  for (const [firstField, secondField] of contract.distinctTextFields ?? []) {
    const first = assertText(proof[firstField], `${label}.${firstField}`);
    const second = assertText(proof[secondField], `${label}.${secondField}`);
    if (first === second) {
      throw new Error(`${label}.${firstField} and ${secondField} must identify distinct controls.`);
    }
  }
  if (contract.structuredActions) {
    const actionAudit = assertObject(proof.actionAudit, `${label}.actionAudit`);
    for (const actionId of contract.structuredActions) {
      assertObject(actionAudit[actionId], `${label}.actionAudit.${actionId}`);
    }
  }
}

function assertVisualReview(evidence, label) {
  const visualReview = assertObject(evidence.visualReview, `${label}.visualReview`);
  const observations = assertTextArray(
    visualReview.observations,
    `${label}.visualReview.observations`,
  );
  if (visualReview.status === 'captured') {
    const screenshotReference = assertText(
      visualReview.screenshotReference,
      `${label}.visualReview.screenshotReference`,
    );
    const screenshotSha256 = assertSha256(
      visualReview.screenshotSha256,
      `${label}.visualReview.screenshotSha256`,
    );
    const candidateRoots = [REPOSITORY_ROOT, process.cwd()];
    let screenshotPath = resolve(REPOSITORY_ROOT, screenshotReference);
    for (const rootCandidate of candidateRoots) {
      const candidatePath = resolve(rootCandidate, screenshotReference);
      if (existsSync(candidatePath)) {
        screenshotPath = candidatePath;
        break;
      }
    }
    if (isAbsolute(screenshotReference)
      || screenshotReference.split(/[\\/]/).includes('..')
      || !existsSync(screenshotPath)) {
      throw new Error(`${label}.visualReview.screenshotReference must be an existing repository file.`);
    }
    const actualScreenshotSha256 = createHash('sha256')
      .update(readFileSync(screenshotPath))
      .digest('hex')
      .toUpperCase();
    if (actualScreenshotSha256 !== screenshotSha256) {
      throw new Error(`${label}.visualReview screenshot hash does not match its repository file.`);
    }
  } else if (visualReview.status === 'blocked') {
    assertText(visualReview.blocker, `${label}.visualReview.blocker`);
  } else {
    throw new Error(`${label}.visualReview.status must be captured or blocked.`);
  }
  return { observations, visualReview };
}

function assertImpactReview(scenario, evidence, label, provenance) {
  const impactReview = assertObject(evidence.impactReview, `${label}.impactReview`);
  const reviewedAt = assertIsoTimestamp(impactReview.reviewedAt, `${label}.impactReview.reviewedAt`);
  const campaignStartedAt = assertIsoTimestamp(
    provenance.campaignStartedAt,
    'P1 fusion packet provenance.campaignStartedAt',
  );
  if (reviewedAt.milliseconds < campaignStartedAt.milliseconds
    || reviewedAt.milliseconds > Date.now() + 5 * 60 * 1000) {
    throw new Error(`${label}.impactReview must belong to the current artifact campaign.`);
  }
  assertText(impactReview.reviewedBy, `${label}.impactReview.reviewedBy`);
  assertText(impactReview.rationale, `${label}.impactReview.rationale`);
  const changedRuntimeFiles = assertTextArray(
    impactReview.changedRuntimeFiles,
    `${label}.impactReview.changedRuntimeFiles`,
  );
  const affectedOwnerIds = assertTextArrayAllowEmpty(
    impactReview.affectedOwnerIds,
    `${label}.impactReview.affectedOwnerIds`,
  );
  if (new Set(changedRuntimeFiles).size !== changedRuntimeFiles.length
    || changedRuntimeFiles.some((file) => (!file.startsWith('src/')
      && !file.startsWith('entrypoints/'))
      || file.includes('..')
      || file.includes('\\'))
    || new Set(affectedOwnerIds).size !== affectedOwnerIds.length
    || affectedOwnerIds.some((ownerId) => !Object.hasOwn(p1FusionOwnerSpecs, ownerId))
    || affectedOwnerIds.includes(scenario.ownerId)
    || impactReview.ownerUnchangedVerified !== true
    || impactReview.packageMatrixVerified !== true) {
    throw new Error(`${label}.impactReview must prove a unique, scoped diff outside the scenario owner.`);
  }
  if (impactReview.currentArtifactId !== provenance.artifactId
    || assertSha256(
      impactReview.currentArtifactSha256,
      `${label}.impactReview.currentArtifactSha256`,
    ) !== provenance.artifactSha256
    || assertSha256(
      impactReview.currentContentScriptSha256,
      `${label}.impactReview.currentContentScriptSha256`,
    ) !== provenance.reloadTarget.contentScriptSha256
    || impactReview.currentArtifactSourceCommit !== provenance.artifactSourceCommit) {
    throw new Error(`${label}.impactReview must bind to the current packet artifact.`);
  }
  if (impactReview.priorArtifactId !== evidence.artifactId
    || assertSha256(
      impactReview.priorArtifactSha256,
      `${label}.impactReview.priorArtifactSha256`,
    ) !== assertSha256(evidence.artifactSha256, `${label}.artifactSha256`)
    || assertSha256(
      impactReview.priorContentScriptSha256,
      `${label}.impactReview.priorContentScriptSha256`,
    ) !== assertSha256(evidence.contentScriptSha256, `${label}.contentScriptSha256`)
    || impactReview.priorCampaignId !== evidence.campaignId
    || !/^[0-9a-f]{40}$/i.test(assertText(
      impactReview.priorArtifactSourceCommit,
      `${label}.impactReview.priorArtifactSourceCommit`,
    ))) {
    throw new Error(`${label}.impactReview must bind to the recorded prior-artifact evidence.`);
  }
  const priorCampaignStartedAt = assertIsoTimestamp(
    impactReview.priorCampaignStartedAt,
    `${label}.impactReview.priorCampaignStartedAt`,
  );
  const priorObservedAt = assertIsoTimestamp(evidence.observedAt, `${label}.observedAt`);
  if (priorObservedAt.milliseconds < priorCampaignStartedAt.milliseconds) {
    throw new Error(`${label}.impactReview prior campaign must start before its evidence.`);
  }
  return impactReview;
}

function assertRecordedEvidence(scenario, label, provenance) {
  const evidence = assertObject(scenario.evidence, `${label}.evidence`);
  const observedAt = assertIsoTimestamp(evidence.observedAt, `${label}.evidence.observedAt`);
  const campaignStartedAt = assertIsoTimestamp(
    provenance.campaignStartedAt,
    'P1 fusion packet provenance.campaignStartedAt',
  );
  const impactReview = scenario.status === 'validated-on-corrective-build'
    ? assertImpactReview(scenario, evidence, `${label}.evidence`, provenance)
    : undefined;
  if ((!impactReview && evidence.campaignId !== provenance.campaignId)
    || (!impactReview && observedAt.milliseconds < campaignStartedAt.milliseconds)
    || observedAt.milliseconds > Date.now() + 5 * 60 * 1000) {
    throw new Error(`${label} evidence must belong to the current artifact campaign.`);
  }
  assertText(evidence.summary, `${label}.evidence.summary`);
  assertTextArray(evidence.references, `${label}.evidence.references`);
  const { visualReview } = assertVisualReview(evidence, `${label}.evidence`);
  if (visualReview.status !== VISUAL_REVIEW_CONTRACT.validatedRequiresStatus) {
    throw new Error(`${label} requires a captured visual review before validation.`);
  }
  if (!impactReview && (evidence.artifactId !== provenance.artifactId
    || assertSha256(evidence.artifactSha256, `${label}.evidence.artifactSha256`)
      !== provenance.artifactSha256
    || assertSha256(
      evidence.contentScriptSha256,
      `${label}.evidence.contentScriptSha256`,
    ) !== provenance.reloadTarget.contentScriptSha256)) {
    throw new Error(`${label} evidence must be bound to the packet artifact and content script.`);
  }
  const target = assertObject(scenario.target, `${label}.target`);
  if (target.confirmed !== true) {
    throw new Error(`${label} cannot be validated without a confirmed target.`);
  }
  parseNetSuiteTargetUrl(target.url, `${label}.target.url`, { absolute: true });
  return { evidence, impactReview, observedAt, target };
}

function assertSavedSearchProof(scenario, label, provenance) {
  const { evidence } = assertRecordedEvidence(scenario, label, provenance);
  const proof = assertObject(evidence.functionalProof, `${label}.evidence.functionalProof`);
  assertProofContractFields(
    proof,
    PROOF_CONTRACTS[scenario.id],
    `${label}.evidence.functionalProof`,
  );
}

function assertAdvancedPdfPreviewProof(scenario, label, provenance) {
  const { evidence } = assertRecordedEvidence(scenario, label, provenance);
  const proof = assertObject(evidence.functionalProof, `${label}.evidence.functionalProof`);
  assertProofContractFields(
    proof,
    PROOF_CONTRACTS[scenario.id],
    `${label}.evidence.functionalProof`,
  );
  const sourceBeforeSha256 = assertSha256(
    proof.sourceBeforeSha256,
    `${label}.evidence.functionalProof.sourceBeforeSha256`,
  );
  const sourceAfterUndoSha256 = assertSha256(
    proof.sourceAfterUndoSha256,
    `${label}.evidence.functionalProof.sourceAfterUndoSha256`,
  );
  if (sourceBeforeSha256 !== sourceAfterUndoSha256) {
    throw new Error(`${label} temporary preview/autocomplete edits must be undone to the source hash.`);
  }
}

const ALLOWED_ACTION_TERMINAL_STATUSES = new Set(['delegated-unobservable', 'success']);

function assertWriteActionAudit(proof, label) {
  const actionAudit = assertObject(proof.actionAudit, `${label}.actionAudit`);
  const actionIds = PROOF_CONTRACTS['advanced-pdf-disposable-write-parity'].structuredActions;
  const correlations = new Set();
  const occurredAt = new Map();
  for (const actionId of actionIds) {
    const action = assertObject(actionAudit[actionId], `${label}.actionAudit.${actionId}`);
    assertText(action.controlIdentity, `${label}.actionAudit.${actionId}.controlIdentity`);
    const correlationId = assertText(
      action.correlationId,
      `${label}.actionAudit.${actionId}.correlationId`,
    );
    if (!/^[A-Za-z0-9._:-]{1,256}$/.test(correlationId) || correlations.has(correlationId)) {
      throw new Error(`${label}.actionAudit.${actionId}.correlationId must be unique and opaque.`);
    }
    correlations.add(correlationId);
    occurredAt.set(
      actionId,
      assertIsoTimestamp(action.occurredAt, `${label}.actionAudit.${actionId}.occurredAt`),
    );
    if (action.expectedClicks !== 1 || action.observedClicks !== 1) {
      throw new Error(`${label}.actionAudit.${actionId} must record exactly one expected and observed click.`);
    }
    if (!ALLOWED_ACTION_TERMINAL_STATUSES.has(action.terminalStatus)) {
      throw new Error(`${label}.actionAudit.${actionId}.terminalStatus must be terminal and successful.`);
    }
  }
  const { cleanup, firstSave, makeCopy, saveAndEdit } = actionAudit;
  for (const [earlier, later] of [
    ['makeCopy', 'firstSave'],
    ['firstSave', 'saveAndEdit'],
    ['saveAndEdit', 'cleanup'],
  ]) {
    if (occurredAt.get(earlier).milliseconds >= occurredAt.get(later).milliseconds) {
      throw new Error(`${label}.actionAudit must preserve Make Copy, first Save, Save & Edit, cleanup order.`);
    }
  }
  if (makeCopy.observedClicks !== proof.makeCopyDelegations
    || firstSave.observedClicks !== proof.firstPersistenceSaveDelegations
    || saveAndEdit.observedClicks !== proof.nativeSaveAndEditDelegations) {
    throw new Error(`${label}.actionAudit click counts must match the write delegation budget.`);
  }
  if (firstSave.controlIdentity !== proof.nativeSaveControlIdentity
    || saveAndEdit.controlIdentity !== proof.nativeSaveAndEditControlIdentity) {
    throw new Error(`${label}.actionAudit native Save identities must match the captured controls.`);
  }
  if (new Set([
    makeCopy.controlIdentity,
    firstSave.controlIdentity,
    saveAndEdit.controlIdentity,
  ]).size !== 3) {
    throw new Error(`${label}.actionAudit Make Copy, Save, and Save & Edit controls must be distinct.`);
  }
  return { actionAudit, cleanup, occurredAt };
}

function assertAdvancedPdfWriteProof(scenario, label, provenance) {
  const {
    evidence,
    impactReview,
    observedAt,
    target,
  } = assertRecordedEvidence(scenario, label, provenance);
  const evidenceCampaignId = impactReview?.priorCampaignId ?? provenance.campaignId;
  const evidenceCampaignStartedAt = impactReview?.priorCampaignStartedAt
    ?? provenance.campaignStartedAt;
  if (target.disposable !== true
    || target.createdThisRun !== true
    || String(target.seedInternalId) !== '49'
    || !/^[1-9]\d*$/.test(String(target.internalId))
    || SCENARIO_SPECS[scenario.id].target.forbiddenInternalIds.includes(String(target.internalId))) {
    throw new Error(
      `${label} requires a confirmed disposable copy created this run from untouched seed 49.`,
    );
  }
  if (target.campaignId !== evidenceCampaignId) {
    throw new Error(`${label} disposable target must belong to the current artifact campaign.`);
  }
  const proof = assertObject(evidence.writeProof, `${label}.evidence.writeProof`);
  assertProofContractFields(
    proof,
    PROOF_CONTRACTS[scenario.id],
    `${label}.evidence.writeProof`,
  );
  const baselineSha256 = assertSha256(
    proof.baselineSha256,
    `${label}.evidence.writeProof.baselineSha256`,
  );
  const draftUrl = parseNetSuiteTargetUrl(
    proof.draftUrlBeforeFirstSave,
    `${label}.evidence.writeProof.draftUrlBeforeFirstSave`,
    { absolute: true },
  );
  const draftIds = draftUrl.searchParams.getAll('id');
  const draftCopyFlags = draftUrl.searchParams.getAll('cp');
  const draftEditFlags = draftUrl.searchParams.getAll('e');
  const draftInternalId = assertText(
    proof.draftInternalIdBeforeFirstSave,
    `${label}.evidence.writeProof.draftInternalIdBeforeFirstSave`,
  );
  const draftCreatedFromInternalId = assertText(
    proof.draftCreatedFromInternalId,
    `${label}.evidence.writeProof.draftCreatedFromInternalId`,
  );
  const explicitCopyRoute = draftCopyFlags.length === 1
    && draftCopyFlags[0]?.toUpperCase() === 'T';
  const nativeCustomiseRoute = draftCopyFlags.length === 0
    && draftIds.length === 1
    && draftIds[0] === '49'
    && draftInternalId === '-1'
    && draftCreatedFromInternalId === '49';
  if (draftUrl.pathname !== SCENARIO_SPECS[scenario.id].target.pathname
    || (!explicitCopyRoute && !nativeCustomiseRoute)
    || draftEditFlags.length !== 1
    || draftEditFlags[0]?.toUpperCase() !== 'T'
    || draftIds.length > 1
    || (draftIds.length === 1 && draftIds[0] !== '49')
    || draftInternalId !== '-1'
    || draftCreatedFromInternalId !== '49') {
    throw new Error(`${label} draftUrlBeforeFirstSave must identify the unsaved Make Copy/Customise draft from seed 49.`);
  }
  const marker = assertText(proof.marker, `${label}.evidence.writeProof.marker`);
  const markerMatch = /^NSP-UAT-(\d{8})-(\d{4})-([A-Za-z0-9][A-Za-z0-9_-]{1,31})$/.exec(marker);
  if (!markerMatch) {
    throw new Error(`${label}.evidence.writeProof.marker must follow NSP-UAT-YYYYMMDD-HHMM-<short>.`);
  }
  const finalState = assertText(proof.finalState, `${label}.evidence.writeProof.finalState`);
  if (proof.firstSaveCreatedInternalId !== String(target.internalId)) {
    throw new Error(`${label} first Save proof must identify the created disposable target.`);
  }
  if (!['1.0', '2.x', 'dom-assisted'].includes(proof.capabilityPath)) {
    throw new Error(`${label}.evidence.writeProof.capabilityPath must record 2.x, 1.0, or dom-assisted.`);
  }
  const { actionAudit, cleanup, occurredAt } = assertWriteActionAudit(
    proof,
    `${label}.evidence.writeProof`,
  );
  const campaignStartedAt = assertIsoTimestamp(
    evidenceCampaignStartedAt,
    impactReview
      ? `${label}.evidence.impactReview.priorCampaignStartedAt`
      : 'P1 fusion packet provenance.campaignStartedAt',
  );
  const markerCreatedAt = assertIsoTimestamp(
    proof.markerCreatedAt,
    `${label}.evidence.writeProof.markerCreatedAt`,
  );
  const markerMinute = markerCreatedAt.timestamp.slice(0, 16).replace(/[-T:]/g, '');
  const firstSaveOccurredAt = occurredAt.get('firstSave');
  if (`${markerMatch[1]}${markerMatch[2]}` !== markerMinute
    || markerCreatedAt.milliseconds < occurredAt.get('makeCopy').milliseconds
    || markerCreatedAt.milliseconds >= firstSaveOccurredAt.milliseconds
    || occurredAt.get('makeCopy').milliseconds < campaignStartedAt.milliseconds
    || observedAt.milliseconds < occurredAt.get('cleanup').milliseconds) {
    throw new Error(`${label} marker and action timestamps must belong to the current ordered campaign.`);
  }
  const targetCreatedAt = assertIsoTimestamp(
    target.createdAt,
    `${label}.target.createdAt`,
  );
  if (targetCreatedAt.timestamp !== firstSaveOccurredAt.timestamp) {
    throw new Error(`${label} target creation timestamp must match the audited first Save.`);
  }
  if (!Number.isInteger(proof.cleanupSaveDelegations)
    || !Number.isInteger(proof.cleanupDeleteDelegations)) {
    throw new Error(`${label} cleanup delegation counts must be integers.`);
  }
  if (cleanup.observedClicks
    !== proof.cleanupSaveDelegations + proof.cleanupDeleteDelegations) {
    throw new Error(`${label} cleanup action audit must match the cleanup delegation budget.`);
  }
  if (proof.cleanupBranch === 'restore') {
    const finalSha256 = assertSha256(
      proof.finalSha256,
      `${label}.evidence.writeProof.finalSha256`,
    );
    if (proof.cleanupSaveDelegations !== 1
      || proof.cleanupDeleteDelegations !== 0
      || cleanup.controlIdentity !== proof.nativeSaveControlIdentity
      || finalState !== 'baseline-restored'
      || proof.baselineRestored !== true
      || proof.deletionVerified !== false
      || finalSha256 !== baselineSha256) {
      throw new Error(`${label} restore cleanup must use one Save, no Delete, and restore the baseline hash.`);
    }
  } else if (proof.cleanupBranch === 'delete') {
    if (proof.cleanupSaveDelegations !== 0
      || proof.cleanupDeleteDelegations !== 1
      || cleanup.controlIdentity === actionAudit.makeCopy.controlIdentity
      || cleanup.controlIdentity === proof.nativeSaveControlIdentity
      || cleanup.controlIdentity === proof.nativeSaveAndEditControlIdentity
      || finalState !== 'deleted-disposable'
      || proof.baselineRestored !== false
      || proof.deletionVerified !== true
      || proof.finalSha256 !== 'not-applicable') {
      throw new Error(`${label} delete cleanup must use one Delete, no cleanup Save, and verify deletion.`);
    }
  } else {
    throw new Error(`${label}.evidence.writeProof.cleanupBranch must be restore or delete.`);
  }
}

function assertFormSublistProof(scenario, label, provenance) {
  const { evidence } = assertRecordedEvidence(scenario, label, provenance);
  const proof = assertObject(evidence.functionalProof, `${label}.evidence.functionalProof`);
  assertProofContractFields(
    proof,
    PROOF_CONTRACTS[scenario.id],
    `${label}.evidence.functionalProof`,
  );
}

function assertWorkflowProof(scenario, label, provenance) {
  const { evidence } = assertRecordedEvidence(scenario, label, provenance);
  const proof = assertObject(evidence.functionalProof, `${label}.evidence.functionalProof`);
  assertProofContractFields(
    proof,
    PROOF_CONTRACTS[scenario.id],
    `${label}.evidence.functionalProof`,
  );
  const unionDetails = assertObject(
    proof.unionDetailsVerified,
    `${label}.evidence.functionalProof.unionDetailsVerified`,
  );
  for (const detailId of ['conditions', 'contexts', 'values', 'rawDetails']) {
    if (unionDetails[detailId] !== true) {
      throw new Error(
        `${label}.evidence.functionalProof.unionDetailsVerified.${detailId} must be true.`,
      );
    }
  }
  const qualified = SCENARIO_SPECS[scenario.id].target.qualified;
  if (proof.cacheWorkflowInternalId !== qualified.internalId) {
    throw new Error(`${label} cache proof must be correlated to the current workflow internal ID.`);
  }
  if (proof.visibleWorkflowCount !== qualified.visibleWorkflowCount
    || proof.visibleStateCount < qualified.visibleStateCountMinimum) {
    throw new Error(`${label} visible Workflow counts must match the qualified target minimums.`);
  }
}

function assertProvenanceBinding(document, browserPacket) {
  const provenance = assertObject(document.provenance, 'P1 fusion packet provenance');
  const campaignStartedAt = assertIsoTimestamp(
    provenance.campaignStartedAt,
    'P1 fusion packet provenance.campaignStartedAt',
  );
  if (provenance.campaignId !== P1_ARTIFACT_CAMPAIGN.id
    || campaignStartedAt.timestamp !== P1_ARTIFACT_CAMPAIGN.startedAt) {
    throw new Error('P1 fusion packet provenance must identify the exact P1 artifact campaign.');
  }
  const chromePacket = assertObject(
    assertObject(browserPacket.browsers, 'Verified P1 browser packet browsers').chrome,
    'Verified P1 browser packet Chrome target',
  );
  const chromeArtifact = browserPacket.artifacts.find(({ id }) => id === 'chrome-production');
  if (!chromeArtifact) throw new Error('Verified P1 browser packet is missing chrome-production.');
  const browserProvenance = assertObject(
    browserPacket.provenance,
    'Verified P1 browser packet provenance',
  );
  const expected = {
    artifactId: 'chrome-production',
    artifactPath: chromeArtifact.path,
    artifactSha256: chromeArtifact.actualSha256,
    artifactSourceCommit: browserProvenance.artifactSourceCommit,
    browser: 'chrome',
    productCommit: browserProvenance.productCommit,
    source: browserProvenance.path,
  };
  for (const [field, expectedValue] of Object.entries(expected)) {
    if (provenance[field] !== expectedValue) {
      throw new Error(`P1 fusion packet provenance.${field} must match ${String(expectedValue)}.`);
    }
  }
  if (chromeArtifact.verified !== true || chromePacket.parityVerified !== true) {
    throw new Error('P1 fusion packet requires verified Chrome package and unpacked/package parity.');
  }
  const reloadTarget = assertObject(
    provenance.reloadTarget,
    'P1 fusion packet provenance.reloadTarget',
  );
  const expectedReload = {
    backgroundSha256: chromePacket.files.background.actualSha256,
    buildPath: chromePacket.buildPath,
    contentScriptSha256: chromePacket.files.contentScript.actualSha256,
    loaderPath: chromePacket.loaderPath,
    manifestSha256: chromePacket.files.manifest.actualSha256,
  };
  for (const [field, expectedValue] of Object.entries(expectedReload)) {
    if (reloadTarget[field] !== expectedValue) {
      throw new Error(
        `P1 fusion packet provenance.reloadTarget.${field} must match ${String(expectedValue)}.`,
      );
    }
  }
}

export function validateP1FusionUatDocument(documentValue, browserPacket) {
  const document = assertObject(documentValue, 'P1 fusion packet');
  if (document.schemaVersion !== 1) {
    throw new Error('P1 fusion packet schemaVersion must be 1.');
  }
  if (document.id !== 'p1-fusion-parity-uat') {
    throw new Error('P1 fusion packet id must be p1-fusion-parity-uat.');
  }
  const retirementRule = assertText(document.retirementRule, 'P1 fusion packet retirementRule');
  if (!/only after every scenario/i.test(retirementRule) || !/blocked or pending/i.test(retirementRule)) {
    throw new Error('P1 fusion packet retirementRule must keep pending/blocked owners out of retirement.');
  }
  if (!isDeepStrictEqual(document.visualReviewContract, VISUAL_REVIEW_CONTRACT)) {
    throw new Error('P1 fusion packet visualReviewContract must remain executable and complete.');
  }
  assertProvenanceBinding(document, browserPacket);

  if (!Array.isArray(document.owners) || document.owners.length !== 4) {
    throw new Error('P1 fusion packet must define exactly four owners.');
  }
  const ownerIds = new Set();
  const ownerLegacyIds = new Set();
  for (const ownerValue of document.owners) {
    const owner = assertObject(ownerValue, 'P1 fusion owner');
    const ownerId = assertText(owner.ownerId, 'P1 fusion ownerId');
    const expected = OWNER_SPECS[ownerId];
    if (!expected || ownerIds.has(ownerId)) {
      throw new Error(`Unexpected or duplicate P1 fusion owner: ${ownerId}.`);
    }
    ownerIds.add(ownerId);
    if (owner.domain !== expected.domain) {
      throw new Error(`P1 fusion owner ${ownerId} must use domain ${expected.domain}.`);
    }
    const legacyIds = assertTextArray(owner.legacyIds, `P1 fusion owner ${ownerId}.legacyIds`);
    assertExactArray(legacyIds, expected.legacyIds, `P1 fusion owner ${ownerId}.legacyIds`);
    for (const legacyId of legacyIds) {
      if (ownerLegacyIds.has(legacyId)) {
        throw new Error(`Duplicate P1 fusion legacy ID: ${legacyId}.`);
      }
      ownerLegacyIds.add(legacyId);
    }
  }
  if (ownerLegacyIds.size !== 11 || ownerLegacyIds.has('script-upload')) {
    throw new Error('P1 fusion packet must bind exactly 11 business-fusion legacy IDs and exclude script-upload.');
  }

  if (!Array.isArray(document.scenarios) || document.scenarios.length !== 6) {
    throw new Error('P1 fusion packet must define exactly six scenarios.');
  }
  const scenarioIds = new Set();
  const scenarioLegacyIds = new Set();
  for (const scenarioValue of document.scenarios) {
    const scenario = assertObject(scenarioValue, 'P1 fusion scenario');
    const scenarioId = assertText(scenario.id, 'P1 fusion scenario id');
    const expected = SCENARIO_SPECS[scenarioId];
    if (!expected || scenarioIds.has(scenarioId)) {
      throw new Error(`Unexpected or duplicate P1 fusion scenario: ${scenarioId}.`);
    }
    scenarioIds.add(scenarioId);
    if (scenario.ownerId !== expected.ownerId || scenario.domain !== expected.domain) {
      throw new Error(`P1 fusion scenario ${scenarioId} has the wrong owner or domain.`);
    }
    if (!ALLOWED_STATUSES.has(scenario.status)) {
      throw new Error(`P1 fusion scenario ${scenarioId} has unsupported status ${String(scenario.status)}.`);
    }
    const scenarioLabel = `P1 fusion scenario ${scenarioId}`;
    const dependsOn = Array.isArray(scenario.dependsOn)
      ? scenario.dependsOn.map((dependencyId, index) => assertText(
        dependencyId,
        `${scenarioLabel}.dependsOn[${index}]`,
      ))
      : null;
    if (!dependsOn) {
      throw new Error(`${scenarioLabel}.dependsOn must be an array.`);
    }
    assertExactArray(dependsOn, expected.dependsOn, `${scenarioLabel}.dependsOn`);
    assertProofContract(scenario, scenarioLabel);
    assertScenarioTarget(scenario, scenarioLabel, expected.target);
    if (isValidatedStatus(scenario.status)) {
      for (const dependencyId of dependsOn) {
        const dependency = document.scenarios.find(({ id }) => id === dependencyId);
        if (!dependency || !isValidatedStatus(dependency.status)) {
          throw new Error(
            `${scenarioLabel} requires validated dependency ${dependencyId}.`,
          );
        }
      }
    }
    const legacyIds = assertTextArray(
      scenario.legacyIds,
      `${scenarioLabel}.legacyIds`,
    );
    assertExactArray(legacyIds, expected.legacyIds, `${scenarioLabel}.legacyIds`);
    legacyIds.forEach((legacyId) => scenarioLegacyIds.add(legacyId));
    for (const field of ['preconditions', 'actions', 'assertions', 'cleanup']) {
      assertTextArray(scenario[field], `${scenarioLabel}.${field}`);
    }
    const runbookSha256 = createHash('sha256')
      .update(JSON.stringify({
        preconditions: scenario.preconditions,
        actions: scenario.actions,
        assertions: scenario.assertions,
        cleanup: scenario.cleanup,
      }))
      .digest('hex')
      .toUpperCase();
    if (runbookSha256 !== expected.runbookSha256) {
      throw new Error(`${scenarioLabel} human runbook must remain pinned to its executable contract.`);
    }
    if (isValidatedStatus(scenario.status)) {
      assertRecordedEvidence(
        scenario,
        scenarioLabel,
        document.provenance,
      );
    }
    if (scenarioId === 'advanced-pdf-disposable-write-parity') {
      const protocol = assertObject(
        scenario.writeProtocol,
        `${scenarioLabel}.writeProtocol`,
      );
      for (const field of [
        'protocol',
        'account',
        'targetRequirement',
        'baseline',
        'marker',
        'write',
        'cleanup',
        'abort',
      ]) {
        assertText(protocol[field], `${scenarioLabel}.writeProtocol.${field}`);
      }
      const sequence = assertTextArray(protocol.sequence, `${scenarioLabel}.writeProtocol.sequence`);
      assertExactArray(sequence, ADVANCED_PDF_WRITE_SEQUENCE, `${scenarioLabel}.writeProtocol.sequence`);
      if (protocol.protocol !== 'docs/WRITE_UAT_PROTOCOL.md'
        || protocol.account !== scenario.target.account
        || !protocol.marker.includes('NSP-UAT-YYYYMMDD-HHMM-<short>')
        || !/seed\s+(?:template\s+)?49/i.test(protocol.targetRequirement)
        || !/(?:this|current)\s+(?:campaign|run|session)/i.test(protocol.targetRequirement)
        || !/unsaved\s+(?:Make Copy\s+)?draft/i.test(protocol.targetRequirement)
        || !/before\s+(?:adding|placing|applying).*marker/i.test(protocol.baseline)
        || !/first\s+Save.*(?:creates|assigns).*internal ID/i.test(protocol.write)) {
        throw new Error(
          `P1 fusion scenario ${scenarioId} must use the repository protocol, exact marker, current-run copy, and untouched seed 49.`,
        );
      }
      if (isValidatedStatus(scenario.status)) {
        assertAdvancedPdfWriteProof(
          scenario,
          scenarioLabel,
          document.provenance,
        );
      }
    }
    if (scenarioId === 'saved-search-owner-parity'
      && isValidatedStatus(scenario.status)) {
      assertSavedSearchProof(scenario, scenarioLabel, document.provenance);
    }
    if (scenarioId === 'advanced-pdf-preview-parity'
      && isValidatedStatus(scenario.status)) {
      assertAdvancedPdfPreviewProof(
        scenario,
        scenarioLabel,
        document.provenance,
      );
    }
    if ((scenarioId === 'form-sublist-layout-parity'
      || scenarioId === 'form-sublist-menu-ergonomics-parity')
      && isValidatedStatus(scenario.status)) {
      assertFormSublistProof(
        scenario,
        scenarioLabel,
        document.provenance,
      );
    }
    if (scenarioId === 'workflow-explorer-parity'
      && isValidatedStatus(scenario.status)) {
      assertWorkflowProof(scenario, scenarioLabel, document.provenance);
    }
  }
  if (scenarioLegacyIds.size !== ownerLegacyIds.size
    || [...ownerLegacyIds].some((legacyId) => !scenarioLegacyIds.has(legacyId))) {
    throw new Error('P1 fusion scenarios must cover all 11 owner-bound legacy IDs.');
  }
  const ownerStatuses = document.owners.map(({ domain, ownerId }) => {
    const statuses = document.scenarios
      .filter((scenario) => scenario.ownerId === ownerId)
      .map((scenario) => scenario.status);
    const status = statuses.every(isValidatedStatus)
      ? statuses.every((value) => value === 'validated-current-artifact')
        ? 'validated-current-artifact'
        : 'validated-on-corrective-build'
      : statuses.includes('blocked-target')
        ? 'blocked-target'
        : 'pending-current-artifact';
    return Object.freeze({ domain, ownerId, status });
  });

  return Object.freeze({
    blockedScenarioIds: Object.freeze(
      document.scenarios.filter(({ status }) => status === 'blocked-target').map(({ id }) => id),
    ),
    legacyIds: Object.freeze([...ownerLegacyIds]),
    ownerIds: Object.freeze([...ownerIds]),
    ownerStatuses: Object.freeze(ownerStatuses),
    pendingScenarioIds: Object.freeze(
      document.scenarios
        .filter(({ status }) => status === 'pending-current-artifact')
        .map(({ id }) => id),
    ),
    carriedForwardScenarioIds: Object.freeze(
      document.scenarios
        .filter(({ status }) => status === 'validated-on-corrective-build')
        .map(({ id }) => id),
    ),
    validatedScenarioIds: Object.freeze(
      document.scenarios
        .filter(({ status }) => isValidatedStatus(status))
        .map(({ id }) => id),
    ),
  });
}

export const p1FusionOwnerSpecs = OWNER_SPECS;
export const p1FusionScenarioSpecs = SCENARIO_SPECS;
