import { P1_CURRENT_SCENARIO_ASSERTIONS } from './p1-browser-evidence-contract.mjs';

const SCENARIO_IDS = Object.freeze([
  'chrome-command-center-dependency-lifecycle',
  'chrome-context-menu-denial-negative',
  'chrome-context-menu-grant-positive',
  'chrome-context-menu-supported-lifecycle',
  'chrome-tab-grouping-denial-negative',
  'chrome-tab-grouping-grant-positive',
  'chrome-tab-grouping-ownership-lifecycle',
  'chrome-side-panel-lifecycle',
]);

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(label + ' must be an object.');
  }
  return value;
}

function objectScenarioIds(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error('input.scenarioIds must be a non-empty array when provided.');
  }
  const ids = value.map((id, index) => text(id, 'input.scenarioIds[' + index + ']'));
  if (new Set(ids).size !== ids.length) {
    throw new Error('input.scenarioIds must not contain duplicates.');
  }
  for (const id of ids) {
    if (!SCENARIO_IDS.includes(id)) {
      throw new Error('input.scenarioIds contains an unknown Chrome scenario: ' + id + '.');
    }
  }
  return ids;
}

function text(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(label + ' must be a non-empty string.');
  }
  return value.trim();
}

function timestamp(value, label) {
  const normalized = text(value, label);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(normalized)
    || !Number.isFinite(Date.parse(normalized))
  ) {
    throw new Error(label + ' must be an ISO timestamp with timezone.');
  }
  return normalized;
}

function sha256(value, label) {
  const normalized = text(value, label).toUpperCase();
  if (!/^[A-F0-9]{64}$/.test(normalized)) {
    throw new Error(label + ' must be a 64-character SHA-256 value.');
  }
  return normalized;
}

function exactChromePins(provenanceValue) {
  const provenance = object(provenanceValue, 'provenance');
  if (provenance.schemaVersion !== 1) throw new Error('provenance.schemaVersion must be 1.');
  if (!Array.isArray(provenance.artifacts)) {
    throw new Error('provenance.artifacts must be an array.');
  }
  const artifact = provenance.artifacts.find(
    (candidate) => candidate?.id === 'chrome-production',
  );
  if (!artifact) throw new Error('provenance must pin chrome-production.');
  const reload = object(
    object(provenance.reloadTargets, 'provenance.reloadTargets').chrome,
    'provenance.reloadTargets.chrome',
  );
  return Object.freeze({
    artifactId: 'chrome-production',
    artifactSha256: sha256(artifact.sha256, 'chrome-production.sha256'),
    backgroundSha256: sha256(
      object(reload.background, 'chrome.background').sha256,
      'chrome.background.sha256',
    ),
    contentScriptSha256: sha256(
      object(reload.contentScript, 'chrome.contentScript').sha256,
      'chrome.contentScript.sha256',
    ),
    manifestSha256: sha256(
      object(reload.manifest, 'chrome.manifest').sha256,
      'chrome.manifest.sha256',
    ),
  });
}

function requireValue(container, key, expected, label) {
  if (container[key] !== expected) {
    throw new Error(label + '.' + key + ' must be ' + JSON.stringify(expected) + '.');
  }
}

function requireValues(container, expectations, label) {
  for (const [key, expected] of Object.entries(expectations)) {
    requireValue(container, key, expected, label);
  }
}

function requireAtLeast(container, key, minimum, label) {
  if (!Number.isInteger(container[key]) || container[key] < minimum) {
    throw new Error(label + '.' + key + ' must be an integer >= ' + minimum + '.');
  }
}

function validateOptionalPermissionDecision(value, label, ownedCountKey) {
  const item = object(value, label);
  requireValue(item, 'permissionBefore', false, label);
  if (item.decisionMode === 'native-prompt-denial') {
    requireValues(item, {
      permissionPromptShown: true,
      permissionDenied: true,
      automatedDenialCovered: false,
    }, label);
  } else if (item.decisionMode === 'prompt-unavailable-automated-denial') {
    requireValues(item, {
      permissionPromptShown: false,
      permissionDenied: false,
      automatedDenialCovered: true,
    }, label);
  } else {
    throw new Error(
      label + '.decisionMode must be "native-prompt-denial" or '
      + '"prompt-unavailable-automated-denial".',
    );
  }
  requireValues(item, {
    permissionAfterCleanup: false,
    featureEnabledAfterCleanup: false,
    [ownedCountKey]: 0,
  }, label);
}

function validateOptionalPermissionGrant(value, label) {
  const item = object(value, label);
  requireValues(item, {
    permissionBefore: false,
    permissionGranted: true,
    permissionAfter: true,
    featureEnabledAfter: true,
  }, label);
  if (item.grantMode === 'native-prompt') {
    requireValue(item, 'permissionPromptShown', true, label);
  } else if (item.grantMode === 'silent-grant') {
    requireValue(item, 'permissionPromptShown', false, label);
  } else {
    throw new Error(
      label + '.grantMode must be "native-prompt" or "silent-grant".',
    );
  }
}

function validateCommandCenter(value) {
  const item = object(value, 'scenarios.commandCenterDependency');
  requireValues(item, {
    commandCenterInitiallyEnabled: false,
    consumerInitiallyEnabled: false,
    consumerEnableAutoEnabledCommandCenter: true,
    disableBlockedWhileConsumerEnabled: true,
    consumerDisableSucceeded: true,
    commandCenterDisableSucceededAfterConsumerDisabled: true,
    commandCenterEnabledAfterCleanup: false,
    consumerEnabledAfterCleanup: false,
  }, 'scenarios.commandCenterDependency');
}

function contextMenu(value) {
  return object(value, 'scenarios.contextMenu');
}

function validateContextMenuDenial(value) {
  validateOptionalPermissionDecision(
    contextMenu(value).denial,
    'scenarios.contextMenu.denial',
    'ownedMenuCountAfterCleanup',
  );
}

function validateContextMenuGrant(value) {
  const grant = object(contextMenu(value).grant, 'scenarios.contextMenu.grant');
  validateOptionalPermissionGrant(grant, 'scenarios.contextMenu.grant');
  requireValues(grant, {
    ownedMenuCountAfter: 1,
    commandCenterCountAfterMenuAction: 1,
    commandCenterCountAfterClose: 0,
  }, 'scenarios.contextMenu.grant');
}

function validateContextMenuLifecycle(value) {
  const lifecycle = object(
    contextMenu(value).lifecycle,
    'scenarios.contextMenu.lifecycle',
  );
  requireValues(lifecycle, {
    permissionInitially: true,
    ownedMenuCountInitially: 1,
    ownedMenuCountAfterDisable: 0,
    ownedMenuCountAfterReEnable: 1,
    ownedMenuCountAfterWorkerRestart: 1,
    duplicateOwnedMenuCountAfterWorkerRestart: 0,
    permissionAfterCleanup: false,
    featureEnabledAfterCleanup: false,
    ownedMenuCountAfterCleanup: 0,
  }, 'scenarios.contextMenu.lifecycle');
}

function tabGrouping(value) {
  return object(value, 'scenarios.tabGrouping');
}

function validateTabGroupingDenial(value) {
  validateOptionalPermissionDecision(
    tabGrouping(value).denial,
    'scenarios.tabGrouping.denial',
    'ownedGroupCountAfterCleanup',
  );
}

function validateTabGroupingGrant(value) {
  const grant = object(tabGrouping(value).grant, 'scenarios.tabGrouping.grant');
  validateOptionalPermissionGrant(grant, 'scenarios.tabGrouping.grant');
  requireValues(grant, {
    groupedIneligibleTabCount: 0,
    ownedGroupCountAfter: 1,
  }, 'scenarios.tabGrouping.grant');
  requireAtLeast(grant, 'eligibleTabCount', 2, 'scenarios.tabGrouping.grant');
  if (grant.groupedEligibleTabCount !== grant.eligibleTabCount) {
    throw new Error(
      'scenarios.tabGrouping.grant.groupedEligibleTabCount must equal eligibleTabCount.',
    );
  }
}

function validateTabGroupingLifecycle(value) {
  const lifecycle = object(
    tabGrouping(value).lifecycle,
    'scenarios.tabGrouping.lifecycle',
  );
  requireValues(lifecycle, {
    permissionInitially: true,
    ownedGroupCountInitially: 1,
    manualOptOutPerformed: true,
    manualOptOutRespectedDuringReconciliation: true,
    freshCycleRegroupedTab: true,
    userRenamePreserved: true,
    userRecolorPreserved: true,
    userMovePreserved: true,
    ownedGroupCountAfterWorkerRestart: 1,
    duplicateOwnedGroupCountAfterWorkerRestart: 0,
    ownedStateCountAfterDisable: 0,
    userOwnedGroupPreservedAfterDisable: true,
    permissionAfterExternalRevoke: false,
    featureEnabledAfterExternalRevoke: false,
    pendingCleanupAfterExternalRevoke: true,
    ownedGroupCountAfterExternalRevoke: 1,
    userOwnedGroupPreservedAfterRevoke: true,
    permissionAfterRecoveryGrant: true,
    featureEnabledAfterRecoveryGrant: true,
    pendingCleanupAfterRecoveryGrant: false,
    ownedGroupCountAfterRecoveryGrant: 1,
    duplicateOwnedGroupCountAfterRecoveryGrant: 0,
    userOwnedGroupPreservedAfterRecoveryGrant: true,
    permissionAfterCleanup: false,
    featureEnabledAfterCleanup: false,
    ownedGroupCountAfterCleanup: 0,
    userOwnedGroupPreservedAfterCleanup: true,
    temporaryTabsClosedAfterCleanup: true,
  }, 'scenarios.tabGrouping.lifecycle');
}

function validateSidePanel(value) {
  const item = object(value, 'scenarios.sidePanel');
  requireValues(item, {
    eligibleContextFollowedActiveTab: true,
    unsupportedContextLockedActions: true,
    panelCountAfterClose: 0,
    panelCountAfterReopen: 1,
    panelCountAfterCleanup: 0,
    overlayResidueCountAfterCleanup: 0,
    menuResidueCountAfterCleanup: 0,
    ownedGroupResidueCountAfterCleanup: 0,
  }, 'scenarios.sidePanel');
}

export function createP1ChromeNativeLifecycleEvidenceTemplate() {
  return {
    schemaVersion: 3,
    scenarioIds: [...SCENARIO_IDS],
    testedBy: '',
    observedAt: '',
    references: [],
    exactReloadTargetLoaded: false,
    consoleErrorCount: null,
    consoleWarningCount: null,
    scenarios: {
      commandCenterDependency: {
        commandCenterInitiallyEnabled: null,
        consumerInitiallyEnabled: null,
        consumerEnableAutoEnabledCommandCenter: null,
        disableBlockedWhileConsumerEnabled: null,
        consumerDisableSucceeded: null,
        commandCenterDisableSucceededAfterConsumerDisabled: null,
        commandCenterEnabledAfterCleanup: null,
        consumerEnabledAfterCleanup: null,
      },
      contextMenu: {
        denial: {
          decisionMode: null,
          permissionBefore: null,
          permissionPromptShown: null,
          permissionDenied: null,
          automatedDenialCovered: null,
          permissionAfterCleanup: null,
          featureEnabledAfterCleanup: null,
          ownedMenuCountAfterCleanup: null,
        },
        grant: {
          grantMode: null,
          permissionBefore: null,
          permissionPromptShown: null,
          permissionGranted: null,
          permissionAfter: null,
          featureEnabledAfter: null,
          ownedMenuCountAfter: null,
          commandCenterCountAfterMenuAction: null,
          commandCenterCountAfterClose: null,
        },
        lifecycle: {
          permissionInitially: null,
          ownedMenuCountInitially: null,
          ownedMenuCountAfterDisable: null,
          ownedMenuCountAfterReEnable: null,
          ownedMenuCountAfterWorkerRestart: null,
          duplicateOwnedMenuCountAfterWorkerRestart: null,
          permissionAfterCleanup: null,
          featureEnabledAfterCleanup: null,
          ownedMenuCountAfterCleanup: null,
        },
      },
      tabGrouping: {
        denial: {
          decisionMode: null,
          permissionBefore: null,
          permissionPromptShown: null,
          permissionDenied: null,
          automatedDenialCovered: null,
          permissionAfterCleanup: null,
          featureEnabledAfterCleanup: null,
          ownedGroupCountAfterCleanup: null,
        },
        grant: {
          grantMode: null,
          permissionBefore: null,
          permissionPromptShown: null,
          permissionGranted: null,
          permissionAfter: null,
          featureEnabledAfter: null,
          eligibleTabCount: null,
          groupedEligibleTabCount: null,
          groupedIneligibleTabCount: null,
          ownedGroupCountAfter: null,
        },
        lifecycle: {
          permissionInitially: null,
          ownedGroupCountInitially: null,
          manualOptOutPerformed: null,
          manualOptOutRespectedDuringReconciliation: null,
          freshCycleRegroupedTab: null,
          userRenamePreserved: null,
          userRecolorPreserved: null,
          userMovePreserved: null,
          ownedGroupCountAfterWorkerRestart: null,
          duplicateOwnedGroupCountAfterWorkerRestart: null,
          ownedStateCountAfterDisable: null,
          userOwnedGroupPreservedAfterDisable: null,
          permissionAfterExternalRevoke: null,
          featureEnabledAfterExternalRevoke: null,
          pendingCleanupAfterExternalRevoke: null,
          ownedGroupCountAfterExternalRevoke: null,
          userOwnedGroupPreservedAfterRevoke: null,
          permissionAfterRecoveryGrant: null,
          featureEnabledAfterRecoveryGrant: null,
          pendingCleanupAfterRecoveryGrant: null,
          ownedGroupCountAfterRecoveryGrant: null,
          duplicateOwnedGroupCountAfterRecoveryGrant: null,
          userOwnedGroupPreservedAfterRecoveryGrant: null,
          permissionAfterCleanup: null,
          featureEnabledAfterCleanup: null,
          ownedGroupCountAfterCleanup: null,
          userOwnedGroupPreservedAfterCleanup: null,
          temporaryTabsClosedAfterCleanup: null,
        },
      },
      sidePanel: {
        eligibleContextFollowedActiveTab: null,
        unsupportedContextLockedActions: null,
        panelCountAfterClose: null,
        panelCountAfterReopen: null,
        panelCountAfterCleanup: null,
        overlayResidueCountAfterCleanup: null,
        menuResidueCountAfterCleanup: null,
        ownedGroupResidueCountAfterCleanup: null,
      },
    },
  };
}

export function prepareP1ChromeNativeLifecycleLedgerEntries(
  inputValue,
  provenanceValue,
) {
  const input = object(inputValue, 'input');
  if (input.schemaVersion !== 3) throw new Error('input.schemaVersion must be 3.');
  requireValue(input, 'exactReloadTargetLoaded', true, 'input');
  requireValue(input, 'consoleErrorCount', 0, 'input');
  requireValue(input, 'consoleWarningCount', 0, 'input');
  if (!Array.isArray(input.references) || input.references.length === 0) {
    throw new Error('input.references must contain at least one evidence reference.');
  }
  const normalizedReferences = input.references.map((reference, index) =>
    text(reference, 'input.references[' + index + ']'));
  const scenarioIds = input.scenarioIds === undefined
    ? [...SCENARIO_IDS]
    : [...objectScenarioIds(input.scenarioIds)];
  const scenarios = object(input.scenarios, 'input.scenarios');
  for (const id of scenarioIds) {
    if (id === 'chrome-command-center-dependency-lifecycle') {
      validateCommandCenter(scenarios.commandCenterDependency);
    } else if (id === 'chrome-context-menu-denial-negative') {
      validateContextMenuDenial(scenarios.contextMenu);
    } else if (id === 'chrome-context-menu-grant-positive') {
      validateContextMenuGrant(scenarios.contextMenu);
    } else if (id === 'chrome-context-menu-supported-lifecycle') {
      validateContextMenuLifecycle(scenarios.contextMenu);
    } else if (id === 'chrome-tab-grouping-denial-negative') {
      validateTabGroupingDenial(scenarios.tabGrouping);
    } else if (id === 'chrome-tab-grouping-grant-positive') {
      validateTabGroupingGrant(scenarios.tabGrouping);
    } else if (id === 'chrome-tab-grouping-ownership-lifecycle') {
      validateTabGroupingLifecycle(scenarios.tabGrouping);
    } else if (id === 'chrome-side-panel-lifecycle') {
      validateSidePanel(scenarios.sidePanel);
    }
  }
  const pins = exactChromePins(provenanceValue);
  const observedAt = timestamp(input.observedAt, 'input.observedAt');
  const testedBy = text(input.testedBy, 'input.testedBy');
  return Object.freeze(scenarioIds.map((id) => Object.freeze({
    id,
    browser: 'chrome',
    status: 'validated-current-artifact',
    evidence: Object.freeze({
      ...pins,
      observedAt,
      testedBy,
      references: normalizedReferences,
      consoleErrorCount: 0,
      consoleWarningCount: 0,
      assertionResults: Object.fromEntries(
        P1_CURRENT_SCENARIO_ASSERTIONS[id].map((assertionId) => [
          assertionId,
          true,
        ]),
      ),
    }),
  })));
}
