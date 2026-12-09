// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const observerState = vi.hoisted(() => ({
  callback: undefined as (() => void) | undefined,
  disconnect: vi.fn(),
}));

vi.mock('../src/core/netsuite/detector', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/core/netsuite/detector')>(),
  getNetSuiteUrlContext: () => ({ accountId: '6840000_SB2' }),
}));

vi.mock('../src/core/observer/observer-bus', () => ({
  subscribeDomMutations: vi.fn((_owner: string, callback: () => void) => {
    observerState.callback = callback;
    return observerState.disconnect;
  }),
}));

import presentationModeEntry from '../src/modules/presentation-mode/module.entry';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

describe('presentation mode account visibility', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    observerState.callback = undefined;
    observerState.disconnect.mockClear();
  });

  afterEach(() => {
    presentationModeEntry.onDisable?.({
      url: 'https://6840000-sb2.app.netsuite.com/app/login/secure/myroles/myroles.nl',
    });
  });

  it('keeps custom My Roles account names visible and clickable', () => {
    document.body.innerHTML = `
      <div id="nsp-role-account-myroles-accounts">
        <a class="nsp-myroles-account-link"
           href="/app/login/secure/changeaccount.nl?company=6840000">Mock Mechanics</a>
        <a class="nsp-myroles-account-link"
           href="/app/login/secure/changeaccount.nl?company=99999"
           style="display: none">Beta Account</a>
      </div>
      <div data-widget="MenuItem" id="native-other" style="display: grid">
        <a href="/app/login/secure/changeaccount.nl?company=99999">Other native account</a>
      </div>`;

    presentationModeEntry.onEnable?.({
      url: 'https://6840000-sb2.app.netsuite.com/app/login/secure/myroles/myroles.nl',
    });

    const customLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>(
      '#nsp-role-account-myroles-accounts .nsp-myroles-account-link',
    ));
    expect(customLinks.map((link) => link.textContent)).toEqual([
      'Mock Mechanics',
      'Beta Account',
    ]);
    expect(customLinks.every((link) => link.style.display !== 'none')).toBe(true);
    expect(customLinks[0].href).toContain('changeaccount.nl?company=6840000');
    expect(document.querySelector<HTMLElement>('#native-other')?.style.display).toBe('none');

    presentationModeEntry.onDisable?.({
      url: 'https://6840000-sb2.app.netsuite.com/app/login/secure/myroles/myroles.nl',
    });
    expect(document.querySelector<HTMLElement>('#native-other')?.style.display).toBe('grid');
  });

  it('treats production, sandbox and release preview as the same account family', () => {
    document.body.innerHTML = `
      <div data-widget="MenuItem" id="prod">
        <a href="/app/login/secure/changeaccount.nl?company=6840000">Production</a>
      </div>
      <div data-widget="MenuItem" id="sandbox">
        <a href="/app/login/secure/changeaccount.nl?company=6840000_SB1">Sandbox</a>
      </div>
      <div data-widget="MenuItem" id="release-preview">
        <a href="/app/login/secure/changeaccount.nl?company=6840000_RP">Release Preview</a>
      </div>`;

    presentationModeEntry.onEnable?.({
      url: 'https://6840000-sb2.app.netsuite.com/app/center/card.nl',
    });

    expect(document.querySelector<HTMLElement>('#prod')?.style.display).not.toBe('none');
    expect(document.querySelector<HTMLElement>('#sandbox')?.style.display).not.toBe('none');
    expect(document.querySelector<HTMLElement>('#release-preview')?.style.display).not.toBe('none');
  });

  it('scopes account visibility and cleanup to the adapter content document', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const embeddedDocument = (document.getElementById('classicIframe') as HTMLIFrameElement).contentDocument!;
    embeddedDocument.body.innerHTML = `
      <div data-widget="MenuItem" id="embedded-other" style="display: grid">
        <a href="/app/login/secure/changeaccount.nl?company=99999">Other account</a>
      </div>`;
    document.body.insertAdjacentHTML('beforeend', `
      <div data-widget="MenuItem" id="host-other" style="display: grid">
        <a href="/app/login/secure/changeaccount.nl?company=99999">Host account</a>
      </div>`);
    const context = {
      settings: {},
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://6840000-sb2.app.netsuite.com/next/sales-order/42',
    };

    presentationModeEntry.onEnable?.(context);

    expect(embeddedDocument.querySelector<HTMLElement>('#embedded-other')?.style.display).toBe('none');
    expect(document.querySelector<HTMLElement>('#host-other')?.style.display).toBe('grid');

    presentationModeEntry.onDisable?.(context);
    expect(embeddedDocument.querySelector<HTMLElement>('#embedded-other')?.style.display).toBe('grid');
  });
});
