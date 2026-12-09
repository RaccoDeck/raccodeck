// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { purgeRetiredRoleMenuArtifacts } from '../src/core/netsuite/retired-role-menu-artifacts';

describe('retired role menu artifact cleanup', () => {
  it('removes only the retired owners and preserves unrelated nodes', () => {
    document.body.innerHTML = `
      <div id="nsp-role-finder-myroles-host"></div>
      <style id="nsp-account-switcher-grouping-style"></style>
      <button data-nsp-switcher-group-header="1" data-nsp-switcher-group-owner="grouping"></button>
      <div id="preserved"></div>
    `;

    purgeRetiredRoleMenuArtifacts(document);

    expect(document.getElementById('nsp-role-finder-myroles-host')).toBeNull();
    expect(document.getElementById('nsp-account-switcher-grouping-style')).toBeNull();
    expect(document.querySelector('[data-nsp-switcher-group-owner="grouping"]')).toBeNull();
    expect(document.getElementById('preserved')).not.toBeNull();
  });
});
