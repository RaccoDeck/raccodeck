// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { buildFixedSublistHeadersCss } from '../src/modules/fixed-sublist-headers/module.entry';
import { fixedSublistHeadersManifest } from '../src/modules/fixed-sublist-headers/module.manifest';

describe('compact dropdown options', () => {
  it('adds only the supported NetSuite dropdown rules when enabled', () => {
    const css = buildFixedSublistHeadersCss({ compactDropdownOptions: true });
    expect(css).toContain('.dropdownDiv .dropdownNotSelected');
    expect(css).toContain('data-widget="ListBox"');
    expect(buildFixedSublistHeadersCss({ compactDropdownOptions: false })).not.toContain('.dropdownDiv .dropdownNotSelected');
  });

  it('keeps compact dropdown options opt-in and localized through its manifest key', () => {
    expect(fixedSublistHeadersManifest.settings).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'compactDropdownOptions', defaultValue: false, labelKey: 'settingFixedSublistCompactDropdownOptionsLabel' }),
    ]));
  });
});
