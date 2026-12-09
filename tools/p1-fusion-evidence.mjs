import { validateP1FusionUatDocument } from './p1-fusion-uat-packet.mjs';

export const P1_FUSION_WRITE_SCENARIO_ID = 'advanced-pdf-disposable-write-parity';

const READ_ONLY_SCENARIO_IDS = Object.freeze([
  'saved-search-owner-parity',
  'advanced-pdf-preview-parity',
  'form-sublist-layout-parity',
  'form-sublist-menu-ergonomics-parity',
  'workflow-explorer-parity',
]);

export const P1_FUSION_SCENARIO_IDS = Object.freeze([
  ...READ_ONLY_SCENARIO_IDS.slice(0, 2),
  P1_FUSION_WRITE_SCENARIO_ID,
  ...READ_ONLY_SCENARIO_IDS.slice(2),
]);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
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

function assertTextArray(value, label) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${label} must be a non-empty array.`);
  }
  return value.map((entry, index) => assertText(entry, `${label}[${index}]`));
}

function nullProofFromContract(contract, scenarioId) {
  const proof = {};
  for (const field of Object.keys(contract.exactCounts ?? {})) proof[field] = null;
  for (const field of contract.trueFlags ?? []) proof[field] = null;
  for (const field of contract.positiveIntegerFields ?? []) proof[field] = null;
  for (const field of contract.requiredTextFields ?? []) proof[field] = null;
  for (const field of Object.keys(contract.exactTextArrays ?? {})) proof[field] = null;
  for (const field of Object.keys(contract.exactTextValues ?? {})) proof[field] = null;
  for (const field of Object.keys(contract.integerRanges ?? {})) proof[field] = null;
  for (const pair of contract.distinctTextFields ?? []) {
    for (const field of pair) proof[field] = null;
  }
  if (contract.structuredActions) {
    proof.actionAudit = Object.fromEntries(contract.structuredActions.map((actionId) => [
      actionId,
      {
        controlIdentity: null,
        correlationId: null,
        expectedClicks: null,
        observedClicks: null,
        occurredAt: null,
        terminalStatus: null,
      },
    ]));
  }
  if (scenarioId === 'workflow-explorer-parity') {
    proof.unionDetailsVerified = {
      conditions: null,
      contexts: null,
      rawDetails: null,
      values: null,
    };
  }
  return proof;
}

function nullVisualReview() {
  return {
    observations: [],
    screenshotReference: null,
    screenshotSha256: null,
    status: null,
  };
}

function scenarioTemplate(scenario) {
  const template = {
    passed: null,
    proof: nullProofFromContract(scenario.proofContract, scenario.id),
    summary: null,
    visualReview: nullVisualReview(),
  };
  if (scenario.id === P1_FUSION_WRITE_SCENARIO_ID) {
    template.authorization = {
      cleanupApproved: null,
      freshUnsavedMakeCopyDraftConfirmed: null,
      seed49Untouched: null,
      writeAuthorized: null,
    };
    template.target = {
      campaignId: null,
      confirmed: null,
      createdAt: null,
      createdThisRun: null,
      internalId: null,
      role: null,
      url: null,
    };
  }
  return template;
}

export function createP1FusionEvidenceTemplate(documentValue) {
  const document = assertObject(documentValue, 'P1 fusion packet');
  if (!Array.isArray(document.scenarios)) {
    throw new Error('P1 fusion packet scenarios must be an array.');
  }
  const byId = new Map(document.scenarios.map((scenario) => [scenario.id, scenario]));
  return {
    schemaVersion: 1,
    mode: 'read-only',
    selectedScenarioIds: null,
    testedBy: null,
    observedAt: null,
    exactArtifactLoaded: null,
    references: [],
    scenarios: Object.fromEntries(P1_FUSION_SCENARIO_IDS.map((scenarioId) => {
      const scenario = byId.get(scenarioId);
      if (!scenario) throw new Error(`P1 fusion packet is missing ${scenarioId}.`);
      return [scenarioId, scenarioTemplate(scenario)];
    })),
  };
}

function verifiedBrowserPacketFromDocument(document) {
  const provenance = document.provenance;
  return {
    artifacts: [{
      actualSha256: provenance.artifactSha256,
      id: provenance.artifactId,
      path: provenance.artifactPath,
      verified: true,
    }],
    browsers: {
      chrome: {
        buildPath: provenance.reloadTarget.buildPath,
        files: {
          background: { actualSha256: provenance.reloadTarget.backgroundSha256 },
          contentScript: { actualSha256: provenance.reloadTarget.contentScriptSha256 },
          manifest: { actualSha256: provenance.reloadTarget.manifestSha256 },
        },
        loaderPath: provenance.reloadTarget.loaderPath,
        parityVerified: true,
      },
    },
    provenance: {
      artifactSourceCommit: provenance.artifactSourceCommit,
      path: provenance.source,
      productCommit: provenance.productCommit,
    },
  };
}

function evidenceFromInput(document, input, scenarioInput, proofKey) {
  return {
    artifactId: document.provenance.artifactId,
    artifactSha256: document.provenance.artifactSha256,
    campaignId: document.provenance.campaignId,
    contentScriptSha256: document.provenance.reloadTarget.contentScriptSha256,
    observedAt: assertText(input.observedAt, 'P1 fusion evidence observedAt'),
    [proofKey]: assertObject(scenarioInput.proof, 'P1 fusion scenario proof'),
    references: assertTextArray(input.references, 'P1 fusion evidence references'),
    summary: assertText(scenarioInput.summary, 'P1 fusion scenario summary'),
    visualReview: assertObject(scenarioInput.visualReview, 'P1 fusion scenario visualReview'),
  };
}

function assertWriteAuthorization(scenarioInput) {
  const authorization = assertObject(
    scenarioInput.authorization,
    'P1 fusion write authorization',
  );
  for (const field of [
    'cleanupApproved',
    'freshUnsavedMakeCopyDraftConfirmed',
    'seed49Untouched',
    'writeAuthorized',
  ]) {
    if (authorization[field] !== true) {
      throw new Error(`P1 fusion write authorization ${field} must be true.`);
    }
  }
}

function selectedScenarioIdsFromInput(input) {
  const allowedIds = input.mode === 'full'
    ? P1_FUSION_SCENARIO_IDS
    : READ_ONLY_SCENARIO_IDS;
  if (input.selectedScenarioIds == null) return [...allowedIds];

  const selectedIds = assertTextArray(
    input.selectedScenarioIds,
    'P1 fusion evidence selectedScenarioIds',
  );
  if (new Set(selectedIds).size !== selectedIds.length) {
    throw new Error('P1 fusion evidence selectedScenarioIds must not contain duplicates.');
  }
  for (const scenarioId of selectedIds) {
    if (!allowedIds.includes(scenarioId)) {
      throw new Error(`P1 fusion evidence mode ${input.mode} cannot select ${scenarioId}.`);
    }
  }
  return selectedIds;
}

export function prepareP1FusionEvidenceDocument(documentValue, inputValue) {
  const document = clone(assertObject(documentValue, 'P1 fusion packet'));
  const input = assertObject(inputValue, 'P1 fusion evidence input');
  if (input.schemaVersion !== 1) throw new Error('P1 fusion evidence schemaVersion must be 1.');
  if (!['read-only', 'full'].includes(input.mode)) {
    throw new Error('P1 fusion evidence mode must be read-only or full.');
  }
  assertText(input.testedBy, 'P1 fusion evidence testedBy');
  if (input.exactArtifactLoaded !== true) {
    throw new Error('P1 fusion evidence must confirm the exact artifact was loaded.');
  }
  const inputScenarios = assertObject(input.scenarios, 'P1 fusion evidence scenarios');
  const requiredIds = selectedScenarioIdsFromInput(input);
  const byId = new Map(document.scenarios.map((scenario) => [scenario.id, scenario]));
  const initiallyValidatedIds = new Set(document.scenarios
    .filter(({ status }) => status === 'validated-current-artifact'
      || status === 'validated-on-corrective-build')
    .map(({ id }) => id));

  for (const scenarioId of requiredIds) {
    const scenario = byId.get(scenarioId);
    const scenarioInput = assertObject(
      inputScenarios[scenarioId],
      `P1 fusion evidence scenario ${scenarioId}`,
    );
    if (scenarioInput.passed !== true) {
      throw new Error(`P1 fusion evidence scenario ${scenarioId} must explicitly pass.`);
    }
    scenario.status = 'validated-current-artifact';
    if (scenarioId === P1_FUSION_WRITE_SCENARIO_ID) {
      assertWriteAuthorization(scenarioInput);
      Object.assign(
        scenario.target,
        assertObject(scenarioInput.target, 'P1 fusion write target'),
      );
      delete scenario.target.blocker;
      scenario.evidence = evidenceFromInput(document, input, scenarioInput, 'writeProof');
    } else {
      scenario.evidence = evidenceFromInput(document, input, scenarioInput, 'functionalProof');
    }
  }

  if (input.mode === 'read-only') {
    const writeInput = assertObject(
      inputScenarios[P1_FUSION_WRITE_SCENARIO_ID],
      `P1 fusion evidence scenario ${P1_FUSION_WRITE_SCENARIO_ID}`,
    );
    if (writeInput.passed === true) {
      throw new Error('Read-only mode cannot validate or authorize the disposable write scenario.');
    }
  }

  const validation = validateP1FusionUatDocument(
    document,
    verifiedBrowserPacketFromDocument(document),
  );
  const expectedValidated = new Set([...initiallyValidatedIds, ...requiredIds]);
  if (validation.validatedScenarioIds.length !== expectedValidated.size
    || validation.validatedScenarioIds.some((id) => !expectedValidated.has(id))) {
    throw new Error('Prepared P1 fusion evidence did not validate exactly the requested scenario set.');
  }
  return document;
}
