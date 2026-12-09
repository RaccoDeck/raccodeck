import { describe, expect, it } from 'vitest';
import {
  hasSidePanelCloseApi,
  hasSidePanelOpenApi,
  isFeatureSupported,
} from '../src/core/browser/capabilities';

describe('browser capability matching', () => {
  it('treats feature browserSupport as supported targets, not cumulative requirements', () => {
    expect(
      isFeatureSupported(
        { chromium: true, firefox: true, safari: false },
        { chromium: true, firefox: false, safari: false },
      ),
    ).toBe(true);

    expect(
      isFeatureSupported(
        { chromium: true, firefox: false, safari: false },
        { chromium: false, firefox: true, safari: false },
      ),
    ).toBe(false);
  });

  it('detects only complete Chrome or Firefox open capabilities', () => {
    expect(hasSidePanelOpenApi({
      sidePanel: {
        open: () => undefined,
        setOptions: () => undefined,
      },
    })).toBe(true);
    expect(hasSidePanelOpenApi({ sidebarAction: { open: () => undefined } })).toBe(true);
    expect(hasSidePanelOpenApi({ sidePanel: { open: () => undefined } })).toBe(false);
    expect(hasSidePanelOpenApi({ sidePanel: { setOptions: () => undefined } })).toBe(false);
    expect(hasSidePanelOpenApi({})).toBe(false);
  });

  it('detects close capability independently from open capability', () => {
    expect(hasSidePanelCloseApi({ sidePanel: { close: () => undefined } })).toBe(true);
    expect(hasSidePanelCloseApi({ sidebarAction: { close: () => undefined } })).toBe(true);
    expect(hasSidePanelCloseApi({ sidePanel: { open: () => undefined } })).toBe(false);
    expect(hasSidePanelCloseApi({ sidebarAction: { open: () => undefined } })).toBe(false);
    expect(hasSidePanelCloseApi({})).toBe(false);
  });
});
