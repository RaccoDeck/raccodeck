import { describe, expect, it } from 'vitest';
import {
  createP1ChromeNativeLifecycleEvidenceTemplate,
  prepareP1ChromeNativeLifecycleLedgerEntries,
} from '../tools/p1-chrome-native-lifecycle-evidence.mjs';

const provenance = {
  schemaVersion: 1,
  artifacts: [{ id: 'chrome-production', sha256: 'A'.repeat(64) }],
  reloadTargets: {
    chrome: {
      background: { sha256: 'B'.repeat(64) },
      contentScript: { sha256: 'C'.repeat(64) },
      manifest: { sha256: 'D'.repeat(64) },
    },
  },
};

function validInput() {
  return {
    schemaVersion: 3,
    testedBy: 'P1 Chrome tester',
    observedAt: '2026-08-02T20:00:00.000Z',
    references: ['capture/chrome-native-lifecycle.json'],
    exactReloadTargetLoaded: true,
    consoleErrorCount: 0,
    consoleWarningCount: 0,
    scenarios: {
      commandCenterDependency: {
        commandCenterInitiallyEnabled: false,
        consumerInitiallyEnabled: false,
        consumerEnableAutoEnabledCommandCenter: true,
        disableBlockedWhileConsumerEnabled: true,
        consumerDisableSucceeded: true,
        commandCenterDisableSucceededAfterConsumerDisabled: true,
        commandCenterEnabledAfterCleanup: false,
        consumerEnabledAfterCleanup: false,
      },
      contextMenu: {
        denial: {
          decisionMode: 'prompt-unavailable-automated-denial',
          permissionBefore: false,
          permissionPromptShown: false,
          permissionDenied: false,
          automatedDenialCovered: true,
          permissionAfterCleanup: false,
          featureEnabledAfterCleanup: false,
          ownedMenuCountAfterCleanup: 0,
        },
        grant: {
          grantMode: 'silent-grant',
          permissionBefore: false,
          permissionPromptShown: false,
          permissionGranted: true,
          permissionAfter: true,
          featureEnabledAfter: true,
          ownedMenuCountAfter: 1,
          commandCenterCountAfterMenuAction: 1,
          commandCenterCountAfterClose: 0,
        },
        lifecycle: {
          permissionInitially: true,
          ownedMenuCountInitially: 1,
          ownedMenuCountAfterDisable: 0,
          ownedMenuCountAfterReEnable: 1,
          ownedMenuCountAfterWorkerRestart: 1,
          duplicateOwnedMenuCountAfterWorkerRestart: 0,
          permissionAfterCleanup: false,
          featureEnabledAfterCleanup: false,
          ownedMenuCountAfterCleanup: 0,
        },
      },
      tabGrouping: {
        denial: {
          decisionMode: 'prompt-unavailable-automated-denial',
          permissionBefore: false,
          permissionPromptShown: false,
          permissionDenied: false,
          automatedDenialCovered: true,
          permissionAfterCleanup: false,
          featureEnabledAfterCleanup: false,
          ownedGroupCountAfterCleanup: 0,
        },
        grant: {
          grantMode: 'silent-grant',
          permissionBefore: false,
          permissionPromptShown: false,
          permissionGranted: true,
          permissionAfter: true,
          featureEnabledAfter: true,
          eligibleTabCount: 2,
          groupedEligibleTabCount: 2,
          groupedIneligibleTabCount: 0,
          ownedGroupCountAfter: 1,
        },
        lifecycle: {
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
        },
      },
      sidePanel: {
        eligibleContextFollowedActiveTab: true,
        unsupportedContextLockedActions: true,
        panelCountAfterClose: 0,
        panelCountAfterReopen: 1,
        panelCountAfterCleanup: 0,
        overlayResidueCountAfterCleanup: 0,
        menuResidueCountAfterCleanup: 0,
        ownedGroupResidueCountAfterCleanup: 0,
      },
    },
  };
}

describe('P1 Chrome native lifecycle evidence preparation', () => {
  it('prepares all eight exact current-artifact ledger entries together', () => {
    const entries = prepareP1ChromeNativeLifecycleLedgerEntries(
      validInput(),
      provenance,
    );

    expect(entries).toHaveLength(8);
    expect(entries.map(({ id }) => id)).toEqual([
      'chrome-command-center-dependency-lifecycle',
      'chrome-context-menu-denial-negative',
      'chrome-context-menu-grant-positive',
      'chrome-context-menu-supported-lifecycle',
      'chrome-tab-grouping-denial-negative',
      'chrome-tab-grouping-grant-positive',
      'chrome-tab-grouping-ownership-lifecycle',
      'chrome-side-panel-lifecycle',
    ]);
    for (const entry of entries) {
      expect(entry).toMatchObject({
        browser: 'chrome',
        status: 'validated-current-artifact',
        evidence: {
          artifactId: 'chrome-production',
          artifactSha256: 'A'.repeat(64),
          backgroundSha256: 'B'.repeat(64),
          contentScriptSha256: 'C'.repeat(64),
          manifestSha256: 'D'.repeat(64),
          consoleErrorCount: 0,
          consoleWarningCount: 0,
        },
      });
      expect(Object.values(entry.evidence.assertionResults).every(Boolean)).toBe(true);
    }
  });

  it('prepares only selected pending scenarios without revalidating completed rows', () => {
    const input = validInput();
    input.scenarioIds = [
      'chrome-context-menu-supported-lifecycle',
      'chrome-tab-grouping-grant-positive',
      'chrome-side-panel-lifecycle',
    ];
    input.scenarios.commandCenterDependency = null;
    input.scenarios.contextMenu.denial = null;
    input.scenarios.contextMenu.grant = null;
    input.scenarios.tabGrouping.denial = null;
    input.scenarios.tabGrouping.lifecycle = null;

    const entries = prepareP1ChromeNativeLifecycleLedgerEntries(input, provenance);

    expect(entries.map(({ id }) => id)).toEqual(input.scenarioIds);
    expect(entries.every(({ status }) => status === 'validated-current-artifact')).toBe(true);
  });

  it.each([
    [[], 'must be a non-empty array'],
    [['chrome-side-panel-lifecycle', 'chrome-side-panel-lifecycle'], 'must not contain duplicates'],
    [['chrome-unknown'], 'contains an unknown Chrome scenario'],
  ])('rejects invalid incremental scenarioIds %#', (scenarioIds, message) => {
    const input = validInput();
    input.scenarioIds = scenarioIds;

    expect(() => prepareP1ChromeNativeLifecycleLedgerEntries(input, provenance))
      .toThrow(message);
  });

  it('also accepts a native prompt denial and native prompt grant when Chrome exposes them', () => {
    const input = validInput();
    for (const feature of ['contextMenu', 'tabGrouping']) {
      input.scenarios[feature].denial = {
        ...input.scenarios[feature].denial,
        decisionMode: 'native-prompt-denial',
        permissionPromptShown: true,
        permissionDenied: true,
        automatedDenialCovered: false,
      };
      input.scenarios[feature].grant = {
        ...input.scenarios[feature].grant,
        grantMode: 'native-prompt',
        permissionPromptShown: true,
      };
    }

    expect(() => prepareP1ChromeNativeLifecycleLedgerEntries(input, provenance))
      .not.toThrow();
  });

  it('emits a non-passing template', () => {
    const template = createP1ChromeNativeLifecycleEvidenceTemplate();

    expect(template.schemaVersion).toBe(3);
    expect(template.scenarioIds).toHaveLength(8);
    expect(template.exactReloadTargetLoaded).toBe(false);
    expect(template.consoleErrorCount).toBeNull();
    expect(template.scenarios.commandCenterDependency.commandCenterInitiallyEnabled)
      .toBeNull();
    expect(template.scenarios.contextMenu.denial.decisionMode).toBeNull();
    expect(template.scenarios.tabGrouping.lifecycle.userRenamePreserved).toBeNull();
    expect(template.scenarios.tabGrouping.lifecycle.pendingCleanupAfterExternalRevoke)
      .toBeNull();
    expect(template.scenarios.tabGrouping.lifecycle.pendingCleanupAfterRecoveryGrant)
      .toBeNull();
    expect(template.scenarios.sidePanel.panelCountAfterCleanup).toBeNull();
  });

  it('rejects the superseded schema v2 input', () => {
    const input = validInput();
    input.schemaVersion = 2;

    expect(() => prepareP1ChromeNativeLifecycleLedgerEntries(input, provenance))
      .toThrow('input.schemaVersion must be 3');
  });

  it.each([
    ['dependency disable bypass', (input) => {
      input.scenarios.commandCenterDependency.disableBlockedWhileConsumerEnabled = false;
    }, 'disableBlockedWhileConsumerEnabled must be true'],
    ['context-menu denial residue', (input) => {
      input.scenarios.contextMenu.denial.ownedMenuCountAfterCleanup = 1;
    }, 'ownedMenuCountAfterCleanup must be 0'],
    ['invented context-menu prompt', (input) => {
      input.scenarios.contextMenu.denial.permissionPromptShown = true;
    }, 'permissionPromptShown must be false'],
    ['silent grant labelled as prompted', (input) => {
      input.scenarios.contextMenu.grant.grantMode = 'native-prompt';
    }, 'permissionPromptShown must be true'],
    ['context-menu restart duplicate', (input) => {
      input.scenarios.contextMenu.lifecycle.duplicateOwnedMenuCountAfterWorkerRestart = 1;
    }, 'duplicateOwnedMenuCountAfterWorkerRestart must be 0'],
    ['ineligible grouped tab', (input) => {
      input.scenarios.tabGrouping.grant.groupedIneligibleTabCount = 1;
    }, 'groupedIneligibleTabCount must be 0'],
    ['eligible tab omitted', (input) => {
      input.scenarios.tabGrouping.grant.groupedEligibleTabCount = 1;
    }, 'groupedEligibleTabCount must equal eligibleTabCount'],
    ['manual opt-out ignored', (input) => {
      input.scenarios.tabGrouping.lifecycle.manualOptOutRespectedDuringReconciliation = false;
    }, 'manualOptOutRespectedDuringReconciliation must be true'],
    ['user group removed', (input) => {
      input.scenarios.tabGrouping.lifecycle.userOwnedGroupPreservedAfterRevoke = false;
    }, 'userOwnedGroupPreservedAfterRevoke must be true'],
    ['external revoke retains permission', (input) => {
      input.scenarios.tabGrouping.lifecycle.permissionAfterExternalRevoke = true;
    }, 'permissionAfterExternalRevoke must be false'],
    ['external revoke leaves feature enabled', (input) => {
      input.scenarios.tabGrouping.lifecycle.featureEnabledAfterExternalRevoke = true;
    }, 'featureEnabledAfterExternalRevoke must be false'],
    ['external revoke drops pending ownership', (input) => {
      input.scenarios.tabGrouping.lifecycle.pendingCleanupAfterExternalRevoke = false;
    }, 'pendingCleanupAfterExternalRevoke must be true'],
    ['external revoke adopts an extra owned group', (input) => {
      input.scenarios.tabGrouping.lifecycle.ownedGroupCountAfterExternalRevoke = 2;
    }, 'ownedGroupCountAfterExternalRevoke must be 1'],
    ['recovery permission remains absent', (input) => {
      input.scenarios.tabGrouping.lifecycle.permissionAfterRecoveryGrant = false;
    }, 'permissionAfterRecoveryGrant must be true'],
    ['recovery feature remains disabled', (input) => {
      input.scenarios.tabGrouping.lifecycle.featureEnabledAfterRecoveryGrant = false;
    }, 'featureEnabledAfterRecoveryGrant must be true'],
    ['recovery leaves pending ownership unresolved', (input) => {
      input.scenarios.tabGrouping.lifecycle.pendingCleanupAfterRecoveryGrant = true;
    }, 'pendingCleanupAfterRecoveryGrant must be false'],
    ['recovery loses the owned group', (input) => {
      input.scenarios.tabGrouping.lifecycle.ownedGroupCountAfterRecoveryGrant = 0;
    }, 'ownedGroupCountAfterRecoveryGrant must be 1'],
    ['recovery duplicates owned grouping', (input) => {
      input.scenarios.tabGrouping.lifecycle.duplicateOwnedGroupCountAfterRecoveryGrant = 1;
    }, 'duplicateOwnedGroupCountAfterRecoveryGrant must be 0'],
    ['recovery removes a user group', (input) => {
      input.scenarios.tabGrouping.lifecycle.userOwnedGroupPreservedAfterRecoveryGrant = false;
    }, 'userOwnedGroupPreservedAfterRecoveryGrant must be true'],
    ['final cleanup retains permission', (input) => {
      input.scenarios.tabGrouping.lifecycle.permissionAfterCleanup = true;
    }, 'permissionAfterCleanup must be false'],
    ['final cleanup leaves feature enabled', (input) => {
      input.scenarios.tabGrouping.lifecycle.featureEnabledAfterCleanup = true;
    }, 'featureEnabledAfterCleanup must be false'],
    ['final cleanup leaves an owned group', (input) => {
      input.scenarios.tabGrouping.lifecycle.ownedGroupCountAfterCleanup = 1;
    }, 'ownedGroupCountAfterCleanup must be 0'],
    ['final cleanup removes a user group', (input) => {
      input.scenarios.tabGrouping.lifecycle.userOwnedGroupPreservedAfterCleanup = false;
    }, 'userOwnedGroupPreservedAfterCleanup must be true'],
    ['side-panel cleanup residue', (input) => {
      input.scenarios.sidePanel.overlayResidueCountAfterCleanup = 1;
    }, 'overlayResidueCountAfterCleanup must be 0'],
    ['console warning', (input) => {
      input.consoleWarningCount = 1;
    }, 'consoleWarningCount must be 0'],
  ])('rejects %s', (_label, mutate, message) => {
    const input = validInput();
    mutate(input);

    expect(() => prepareP1ChromeNativeLifecycleLedgerEntries(input, provenance))
      .toThrow(message);
  });
});
