import { describe, expect, it } from 'vitest';
import { canRunInFrame } from '../src/core/frame-support';
import { multiselectResizerManifest } from '../src/modules/multiselect-resizer/module.manifest';
import { editRecordHotkeyManifest } from '../src/modules/edit-record-hotkey/module.manifest';

describe('content frame support', () => {
  it('keeps modules top-frame only unless they explicitly opt into all frames', () => {
    expect(canRunInFrame(editRecordHotkeyManifest, { isTopFrame: true })).toBe(true);
    expect(canRunInFrame(editRecordHotkeyManifest, { isTopFrame: false })).toBe(false);
  });

  it('allows multiselect resizing inside NetSuite form iframes', () => {
    expect(multiselectResizerManifest.frameSupport).toBe('all');
    expect(canRunInFrame(multiselectResizerManifest, { isTopFrame: false })).toBe(true);
  });
});
