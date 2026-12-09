import type { FeatureFrameSupport } from './feature-contract';

export interface FrameContext {
  isTopFrame: boolean;
}

export function canRunInFrame(
  feature: { frameSupport?: FeatureFrameSupport },
  frame: FrameContext,
): boolean {
  if (feature.frameSupport === 'all') return true;
  return frame.isTopFrame;
}
