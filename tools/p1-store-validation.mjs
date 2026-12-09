const VALIDATED = 'validated-current-artifact';
const PENDING = 'pending-external-validation';

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value;
}

function text(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

function timestamp(value, label) {
  const normalized = text(value, label);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(normalized)
    || !Number.isFinite(Date.parse(normalized))
  ) {
    throw new Error(`${label} must be an ISO timestamp with timezone.`);
  }
  return normalized;
}

function sha256(value, label) {
  const normalized = text(value, label).toUpperCase();
  if (!/^[A-F0-9]{64}$/.test(normalized)) {
    throw new Error(`${label} must be a 64-character SHA-256 value.`);
  }
  return normalized;
}

function artifact(provenance, id) {
  const match = provenance.artifacts?.find((candidate) => candidate.id === id);
  if (!match) throw new Error(`Missing provenance artifact ${id}.`);
  return match;
}

function requireValue(container, key, expected, label) {
  if (container[key] !== expected) {
    throw new Error(`${label}.${key} must be ${JSON.stringify(expected)}.`);
  }
}

function validateExternalGate(value, label, browser, expectedArtifact, extensionVersion) {
  const gate = object(value, label);
  if (![VALIDATED, PENDING].includes(gate.status)) {
    throw new Error(`${label}.status must be ${VALIDATED} or ${PENDING}.`);
  }
  if (!Array.isArray(gate.references) || gate.references.length === 0) {
    throw new Error(`${label}.references must contain evidence.`);
  }
  gate.references.forEach((reference, index) => text(reference, `${label}.references[${index}]`));
  if (gate.status === PENDING) text(gate.nextAction, `${label}.nextAction`);
  if (gate.status === VALIDATED) {
    timestamp(gate.observedAt, `${label}.observedAt`);
    text(gate.testedBy, `${label}.testedBy`);
    text(gate.cleanProfileReference, `${label}.cleanProfileReference`);
    requireValue(gate, 'installedExtensionVersion', extensionVersion, label);
    requireValue(gate, 'unresolvedFindingCount', 0, label);
    requireValue(gate, 'publicationActionTaken', false, label);
    if (browser === 'chrome') {
      requireValue(gate, 'uploadedArtifactSha256', expectedArtifact.sha256, label);
      requireValue(gate, 'uploadAccepted', true, label);
      requireValue(gate, 'acceptedPackageInstalled', true, label);
      text(gate.storeItemReference, `${label}.storeItemReference`);
    } else {
      requireValue(gate, 'sourceArtifactSha256', expectedArtifact.sha256, label);
      requireValue(gate, 'signingAccepted', true, label);
      requireValue(gate, 'signedPackageInstalled', true, label);
      text(gate.geckoAddonId, `${label}.geckoAddonId`);
      const signedPackageSha256 = sha256(
        gate.signedPackageSha256,
        `${label}.signedPackageSha256`,
      );
      if (signedPackageSha256 === expectedArtifact.sha256) {
        throw new Error(`${label}.signedPackageSha256 must identify the returned signed package.`);
      }
    }
  }
  return gate.status;
}

export function validateP1StoreValidation(documentValue, provenanceValue, amoValue) {
  const document = object(documentValue, 'store validation');
  const provenance = object(provenanceValue, 'provenance');
  const amo = object(amoValue, 'AMO lint report');
  if (document.schemaVersion !== 1) throw new Error('store validation schemaVersion must be 1.');
  if (document.artifactSourceCommit !== provenance.artifactSourceCommit) {
    throw new Error('Store validation artifact source does not match provenance.');
  }

  const chromeArtifact = artifact(provenance, 'chrome-production');
  const firefoxArtifact = artifact(provenance, 'firefox-production');
  const chrome = object(document.browsers?.chrome, 'store validation browsers.chrome');
  const firefox = object(document.browsers?.firefox, 'store validation browsers.firefox');
  for (const [browser, actual, expected] of [
    ['chrome', chrome, chromeArtifact],
    ['firefox', firefox, firefoxArtifact],
  ]) {
    if (actual.artifactId !== expected.id || actual.artifactSha256 !== expected.sha256) {
      throw new Error(`${browser} store artifact does not match provenance.`);
    }
    if (actual.localPackageValidation !== VALIDATED) {
      throw new Error(`${browser} local package validation must be ${VALIDATED}.`);
    }
  }

  if (
    amo.currentArtifact?.artifactSourceCommit !== provenance.artifactSourceCommit
    || amo.currentArtifact?.sha256 !== firefoxArtifact.sha256
    || amo.summary?.errors !== 0
    || amo.summary?.notices !== 0
  ) {
    throw new Error('AMO lint report is not bound to the exact Firefox artifact or has errors.');
  }
  if (firefox.amoLintWarnings !== amo.summary.warnings) {
    throw new Error('Firefox AMO warning count does not match the exact lint report.');
  }

  const extensionVersion = text(provenance.extensionVersion, 'provenance.extensionVersion');
  const chromeStatus = validateExternalGate(
    chrome.storeValidation,
    'browsers.chrome.storeValidation',
    'chrome',
    chromeArtifact,
    extensionVersion,
  );
  const firefoxStatus = validateExternalGate(
    firefox.storeValidation,
    'browsers.firefox.storeValidation',
    'firefox',
    firefoxArtifact,
    extensionVersion,
  );
  const pendingGateIds = [];
  if (chromeStatus !== VALIDATED) pendingGateIds.push('chrome-web-store-validation-install');
  if (firefoxStatus !== VALIDATED) pendingGateIds.push('firefox-amo-signing-install');
  return Object.freeze({
    pendingGateIds: Object.freeze(pendingGateIds),
    releaseReady: pendingGateIds.length === 0,
    steps: Object.freeze([
      ...(chromeStatus === PENDING ? [{
        id: 'chrome-web-store-validation-install',
        action: chrome.storeValidation.nextAction,
      }] : []),
      ...(firefoxStatus === PENDING ? [{
        id: 'firefox-amo-signing-install',
        action: firefox.storeValidation.nextAction,
      }] : []),
    ].map((step) => Object.freeze(step))),
  });
}

function selectedBrowserIds(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error('input.browserIds must be a non-empty array.');
  }
  const ids = value.map((id, index) => text(id, `input.browserIds[${index}]`));
  if (new Set(ids).size !== ids.length) {
    throw new Error('input.browserIds must not contain duplicates.');
  }
  if (ids.some((id) => id !== 'chrome' && id !== 'firefox')) {
    throw new Error('input.browserIds may contain only chrome and firefox.');
  }
  return ids;
}

export function createP1StoreValidationEvidenceTemplate(provenanceValue) {
  const provenance = object(provenanceValue, 'provenance');
  const chromeArtifact = artifact(provenance, 'chrome-production');
  const firefoxArtifact = artifact(provenance, 'firefox-production');
  const extensionVersion = text(provenance.extensionVersion, 'provenance.extensionVersion');
  return {
    schemaVersion: 1,
    browserIds: ['chrome', 'firefox'],
    browsers: {
      chrome: {
        observedAt: '',
        testedBy: '',
        references: [],
        cleanProfileReference: '',
        installedExtensionVersion: extensionVersion,
        unresolvedFindingCount: null,
        publicationActionTaken: null,
        uploadedArtifactSha256: chromeArtifact.sha256,
        uploadAccepted: null,
        acceptedPackageInstalled: null,
        storeItemReference: '',
      },
      firefox: {
        observedAt: '',
        testedBy: '',
        references: [],
        cleanProfileReference: '',
        installedExtensionVersion: extensionVersion,
        unresolvedFindingCount: null,
        publicationActionTaken: null,
        sourceArtifactSha256: firefoxArtifact.sha256,
        signingAccepted: null,
        signedPackageInstalled: null,
        signedPackageSha256: '',
        geckoAddonId: '',
      },
    },
  };
}

export function prepareP1StoreValidationEvidence(
  documentValue,
  provenanceValue,
  amoValue,
  inputValue,
) {
  const input = object(inputValue, 'input');
  if (input.schemaVersion !== 1) throw new Error('input.schemaVersion must be 1.');
  const ids = selectedBrowserIds(input.browserIds);
  const inputBrowsers = object(input.browsers, 'input.browsers');
  const prepared = structuredClone(object(documentValue, 'store validation'));
  for (const id of ids) {
    const evidence = object(inputBrowsers[id], `input.browsers.${id}`);
    prepared.browsers[id].storeValidation = {
      ...structuredClone(evidence),
      status: VALIDATED,
    };
  }
  validateP1StoreValidation(prepared, provenanceValue, amoValue);
  return prepared;
}

export const P1_STORE_VALIDATION_STATUSES = Object.freeze({ PENDING, VALIDATED });
