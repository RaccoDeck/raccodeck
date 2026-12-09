import type { FeatureContext } from '../../platform/contracts';
import { inspectNetSuiteAnchors, resolveNetSuitePageContext } from '../../platform/netsuite';
import { getFeatureRuntimeSnapshot, subscribeFeatureRuntimeState } from '../../platform/runtime/feature-state';
import { writeClipboardText } from '../../core/clipboard';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { t } from '../../ui/i18n';
import { getObserverBusDiagnostics } from '../../core/observer/observer-bus';
import { isNetSuitePageUrl } from '../../core/netsuite/hosts';

export function buildSafePlatformDiagnostics(context: FeatureContext, root: Document) {
  // Re-resolve: a persisted panel may outlive a replaced iframe or SPA route.
  const hostDocument = context.uiAdapter?.hostDocument ?? root;
  const liveUrl = hostDocument.URL;
  const page = resolveNetSuitePageContext(hostDocument, {
    hostUrl: isNetSuitePageUrl(liveUrl, context.url) ? liveUrl : context.url,
  });
  const inspected = inspectNetSuiteAnchors(page);
  return {
    schemaVersion: 1,
    page: inspected.page,
    capabilities: { fields: page.capabilities.recordFields.state, sublists: page.capabilities.recordSublists.state },
    // Never export DOM IDs/classes/attributes, URL parameters, account IDs or field data.
    anchors: inspected.anchors.map(({ id, status, target, variant }) => ({ id, status, target, variant })),
    runtime: getFeatureRuntimeSnapshot(),
    sharedObservers: getObserverBusDiagnostics(),
  };
}

export function renderPlatformDiagnostics(container: HTMLElement, context: FeatureContext): void {
  const doc = container.ownerDocument;
  const section = doc.createElement('section');
  section.dataset.nspPlatformDiagnostics = '1';
  const heading = doc.createElement('h3');
  heading.textContent = t('platformDiagnosticsTitle', 'Platform and anchor diagnostics');
  const explanation = doc.createElement('p');
  explanation.textContent = t('platformDiagnosticsPrivacy', 'Local diagnostics distinguish enabled preferences from actual applicability. Safe export excludes URLs, account data and DOM attributes.');
  const refresh = doc.createElement('button');
  refresh.type = 'button';
  refresh.append(createSvgIcon(doc, 'refresh'), doc.createTextNode(` ${t('platformDiagnosticsRefresh', 'Refresh diagnostics')}`));
  const copy = doc.createElement('button');
  copy.type = 'button';
  copy.append(createSvgIcon(doc, 'copy'), doc.createTextNode(` ${t('platformDiagnosticsCopy', 'Copy safe diagnostics')}`));
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const output = doc.createElement('pre');
  output.style.cssText = 'max-height:360px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere';
  let snapshot = buildSafePlatformDiagnostics(context, doc);
  const update = () => {
    snapshot = buildSafePlatformDiagnostics(context, doc);
    output.textContent = JSON.stringify(snapshot, null, 2);
  };
  refresh.addEventListener('click', update);
  copy.addEventListener('click', () => {
    copy.disabled = true;
    copy.setAttribute('aria-busy', 'true');
    void writeClipboardText(JSON.stringify(buildSafePlatformDiagnostics(context, doc), null, 2), doc)
      .then(() => { status.textContent = t('platformDiagnosticsCopied', 'Safe diagnostics copied.'); })
      .catch(() => { status.textContent = t('platformDiagnosticsCopyFailed', 'Unable to copy diagnostics.'); })
      .finally(() => { copy.disabled = false; copy.removeAttribute('aria-busy'); });
  });
  update();
  if (context.scope) context.scope.add(subscribeFeatureRuntimeState(update));
  section.append(heading, explanation, refresh, copy, status, output);
  container.append(section);
}
