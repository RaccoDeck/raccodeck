import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getRecordIdFromUrl } from '../../core/netsuite/record-context';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';

const BUTTON_ID = 'nsp-copy-record-id-btn';
let activeLease: OverlayLease | undefined;
let activeRecordId: string | undefined;
let feedbackTimer: number | undefined;
let activeDocument: Document | undefined;

function getButton(root: Document): HTMLButtonElement | null {
  return root.getElementById(BUTTON_ID) as HTMLButtonElement | null;
}

function cleanup(contextDocument?: Document): void {
  const runtimeDocument = activeDocument;
  if (feedbackTimer !== undefined) runtimeDocument?.defaultView?.clearTimeout(feedbackTimer);
  feedbackTimer = undefined;
  activeLease?.release();
  activeLease = undefined;
  activeRecordId = undefined;
  runtimeDocument && getButton(runtimeDocument)?.remove();
  if (contextDocument && contextDocument !== runtimeDocument) getButton(contextDocument)?.remove();
  activeDocument = undefined;
}

function recordIdFromContext(context: FeatureContext): string | undefined {
  try {
    const root = context.uiAdapter?.hostDocument ?? document;
    const url = new URL(context.url, root.location?.href ?? location.href);
    return getRecordIdFromUrl(url.href);
  } catch {
    return undefined;
  }
}

const entry: FeatureEntry = {
  onDisable(context) {
    cleanup(context.uiAdapter?.hostDocument ?? document);
  },
};

export default entry;
