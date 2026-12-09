import type { FeatureEntry } from '../../core/feature-contract';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

export function isMfaChallengeUrl(url = location.href): boolean {
  return /\/app\/login\/secure\/loginchallenge\/entry\.nl/i.test(url);
}

export function renderMfaTrustDeviceSafetyPanel(container: HTMLElement, url = location.href): void {
  const ownerDocument = container.ownerDocument;
  const root = ownerDocument.createElement('section');
  root.dataset.nspMfaTrustDeviceBoundary = 'manual-only';

  const title = ownerDocument.createElement('h2');
  title.textContent = t('mfaTrustDeviceSafetyTitle', 'MFA and trusted devices stay manual');

  const boundary = ownerDocument.createElement('p');
  boundary.textContent = t(
    'mfaTrustDeviceSafetyBoundary',
    'RaccoDeck never selects trust-device preferences, enters authentication factors, or submits MFA challenges.',
  );

  const pageStatus = ownerDocument.createElement('p');
  pageStatus.className = 'muted';
  pageStatus.textContent = isMfaChallengeUrl(url)
    ? t(
        'mfaTrustDeviceChallengeDetected',
        'A NetSuite MFA challenge is open. Complete every authentication and trust-device choice directly in NetSuite.',
      )
    : t(
        'mfaTrustDeviceNoChallenge',
        'No NetSuite MFA challenge was detected on the current page.',
      );

  const instruction = ownerDocument.createElement('p');
  instruction.textContent = t(
    'mfaTrustDeviceManualInstruction',
    'Use only NetSuite controls for MFA and trusted-device decisions. This informational module does not inspect or change those controls.',
  );

  root.append(title, boundary, pageStatus, instruction);
  container.replaceChildren(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'mfa-trust-device', context });
  },
  renderPanel(container, context) {
    renderMfaTrustDeviceSafetyPanel(container, context.url);
  },
};

export default entry;
