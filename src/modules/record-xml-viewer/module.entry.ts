import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { detectNetSuitePageType } from '../../core/netsuite/detector';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';

const BUTTON_ID = 'nsp-view-xml-btn';
let activeLease: OverlayLease | undefined;
let activeUrl: string | undefined;
let activeDocument: Document | undefined;

function getViewButton(root: Document): HTMLAnchorElement | null {
  return root.getElementById(BUTTON_ID) as HTMLAnchorElement | null;
}

function embeddedContentUrl(context: FeatureContext): string | undefined {
  const adapter = context.uiAdapter;
  if (!adapter || adapter.contentDocument === adapter.hostDocument) return undefined;
  try {
    const documentUrl = adapter.contentDocument.location?.href;
    if (documentUrl && documentUrl !== 'about:blank') return documentUrl;
  } catch {
    // A same-origin iframe can still expose its bounded src attribute below.
  }
  const frame = Array.from(adapter.hostDocument.querySelectorAll<HTMLIFrameElement>('iframe'))
    .find((candidate) => {
      try {
        return candidate.contentDocument === adapter.contentDocument;
      } catch {
        return false;
      }
    });
  return frame?.getAttribute('src') ?? undefined;
}

export function buildRecordXmlViewerUrl(context: FeatureContext): string | undefined {
  const hostDocument = context.uiAdapter?.hostDocument ?? document;
  const hostUrl = context.url || hostDocument.location?.href || location.href;
  const candidates = [embeddedContentUrl(context), context.url];
  for (const candidate of candidates) {
    const url = resolveSameOriginNetSuiteHttpsUrl(candidate, hostUrl);
    // Legacy &xml=T is unsupported on NetSuite Next; pure /next/ routes are excluded by this check.
    if (!url || !/^\/app\/.*\.nl$/i.test(url.pathname) || detectNetSuitePageType(url.href) !== 'record') continue;
    const recordId = url.searchParams.get('id')?.trim() ?? '';
    if (!/^[1-9]\d*$/.test(recordId)) continue;
    url.hash = '';
    url.searchParams.set('xml', 'T');
    return url.toString();
  }
  return undefined;
}

function cleanup(root = activeDocument): void {
  activeLease?.release();
  activeLease = undefined;
  activeUrl = undefined;
  root && getViewButton(root)?.remove();
  activeDocument = undefined;
}

const entry: FeatureEntry = {
  onDisable(context) {
    cleanup(context.uiAdapter?.hostDocument ?? document);
  },
};

export default entry;
